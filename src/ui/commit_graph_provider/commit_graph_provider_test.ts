/**
 * @license
 * Copyright 2026 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import 'jasmine';
import * as vscode from 'vscode';
import {
  Channel,
  getExtensionApi,
} from '../../../third_party/vscode/rpc_protocol/rpc_protocol';
import {
  isRpcRequest,
  isRpcResponse,
} from '../../../third_party/vscode/rpc_protocol/rpc_protocol_utils';
import {Api, CommitId, OperationId, RepoState} from '../../api/api';
import {ApiImpl} from '../../api/api_impl';
import {SubprocessClient} from '../../client/subprocess_client';
import {Logger} from '../../logging/logger';
import {removeGlobalLogger, setGlobalLogger} from '../../logging/logging';
import {
  FakeCancellationTokenSource,
  FakeFileSystemWatcher,
  FakeWebviewView,
} from '../../testing/fakes';
import {fakeVscode, installVscode} from '../../testing/install_vscode';
import {newRepo} from '../../testing/new_repo';
import {ExtensionShape} from '../commit_graph/api/extension_shape';
import {WebviewState} from '../commit_graph/api/types';
import {WebviewShape} from '../commit_graph/api/webview_shape';
import {
  getFocusModeConfigCache,
  removeFocusModeConfigCache,
} from '../config/focus_mode_config';
import {CommitGraphViewProvider} from './commit_graph_provider';
import {ExtensionShapeImpl} from './extension_shape_impl';
import {StateConverter} from './state_converter';

describe('CommitGraphViewProvider', () => {
  const {jj, repo} = newRepo();
  let api: ApiImpl;
  let stateConverter: StateConverter;
  let commitGraph: ExtensionShapeImpl;
  let provider: CommitGraphViewProvider;
  let views: FakeWebviewView[];

  beforeEach(async () => {
    installVscode();
    api = new ApiImpl(
      new SubprocessClient(repo.workspaceRoot),
      new FakeFileSystemWatcher(),
    );
    await api.initialStateLoaded;
    stateConverter = new StateConverter();
    commitGraph = new ExtensionShapeImpl(api, stateConverter);
    provider = new CommitGraphViewProvider(
      vscode.Uri.file('/ext'),
      commitGraph,
    );
    views = [];
  });

  afterEach(async () => {
    for (const view of views) {
      view.dispose();
    }
    commitGraph.dispose();
    await api.dispose();
    removeFocusModeConfigCache();
  });

  async function openWebview() {
    const view = new FakeWebviewView(CommitGraphViewProvider.viewType);
    views.push(view);

    const states: WebviewState[] = [];
    let pendingState: WebviewState | undefined;
    let onNextState: ((state: WebviewState) => void) | undefined;
    const webviewShape = jasmine.createSpyObj<WebviewShape>('WebviewShape', {
      $setState: Promise.resolve(),
      $openSearchBox: Promise.resolve(),
    });
    webviewShape.$setState.and.callFake(async (state: WebviewState) => {
      states.push(state);
      pendingState = state;
    });

    const webviewChannel: Channel = {
      postMessage: (msg) => {
        queueMicrotask(() => {
          view.webview.onDidReceiveMessageEmitter.fire(msg);
          if (
            isRpcResponse(msg) &&
            pendingState !== undefined &&
            onNextState !== undefined
          ) {
            const state = pendingState;
            const resolve = onNextState;
            pendingState = undefined;
            onNextState = undefined;
            resolve(state);
          }
        });
      },
      onMessage: (cb) => view.webview.onDidPostMessage(cb),
    };
    const {api: extensionApi, disposable: rpcDisposable} = getExtensionApi<
      ExtensionShape,
      WebviewShape
    >(webviewChannel, () => webviewShape);
    view.onDidDispose(() => rpcDisposable.dispose());

    const cts = new FakeCancellationTokenSource();
    await provider.resolveWebviewView(view, {state: undefined}, cts.token);
    cts.dispose();
    await extensionApi.$webviewReady();

    return {
      view,
      extensionApi,
      webviewShape,
      states,
      postedRpcRequests: () => view.webview.postedMessages.filter(isRpcRequest),
      nextState: () => {
        pendingState = undefined;
        return new Promise<WebviewState>((resolve) => {
          onNextState = resolve;
        });
      },
      dispose: () => view.dispose(),
    };
  }

  it('detaches webviewApi on dispose, evicts missing selections, and skips state conversion and RPC posts', async () => {
    await jj('describe', '-m', 'c1');
    await jj('new', '-m', 'c2');
    await jj('new', '-m', 'wc');
    await api.refresh();

    const first = await openWebview();
    const c1 = first.states[0].states[0].commits.find(
      (c) => c.shortDescription === 'c1',
    )!;
    await first.extensionApi.$onClick(undefined, c1.hash, false, false);
    expect(
      commitGraph.getMultiSelected().has(new CommitId(c1.hash)),
    ).toBeTrue();
    expect(commitGraph.getSelectedCommit()?.id.hex).toBe(c1.hash);

    first.dispose();
    first.view.webview.postedMessages.length = 0;
    first.webviewShape.$setState.calls.reset();
    const createStateSpy = spyOn(
      stateConverter,
      'createCommitGraphState',
    ).and.callThrough();

    const selectionCleared = new Promise<void>((resolve) => {
      const sub = commitGraph.selectedCommitManager.onDidChange((commit) => {
        if (commit === undefined) {
          sub.dispose();
          resolve();
        }
      });
    });
    await jj('abandon', 'subject(c1)');
    await api.refresh();
    await selectionCleared;

    expect(
      commitGraph.getMultiSelected().has(new CommitId(c1.hash)),
    ).toBeFalse();
    expect(createStateSpy).not.toHaveBeenCalled();
    expect(first.postedRpcRequests()).toEqual([]);
    expect(first.webviewShape.$setState).not.toHaveBeenCalled();

    const getRepoStateSpy = spyOn(api, 'getRepoState').and.callThrough();
    fakeVscode().workspace.onDidChangeConfigurationEmitter.fire({
      affectsConfiguration: (section) => section === 'jj.graph.showChangeId',
    });
    expect(getRepoStateSpy).toHaveBeenCalledTimes(1);
    await getRepoStateSpy.calls.mostRecent().returnValue;

    expect(createStateSpy).not.toHaveBeenCalled();
    expect(first.postedRpcRequests()).toEqual([]);
  });

  it('does not detach a newly resolved webview when an older webviewView disposes late', async () => {
    const first = await openWebview();
    const second = await openWebview();

    first.dispose();
    first.view.webview.postedMessages.length = 0;
    first.webviewShape.$setState.calls.reset();
    second.webviewShape.$setState.calls.reset();

    const secondStatePromise = second.nextState();
    await jj('describe', '-m', 'updated after move');
    await api.refresh();
    const nextState = await secondStatePromise;

    expect(
      nextState.states[0].commits.some(
        (c) => c.shortDescription === 'updated after move',
      ),
    ).toBeTrue();
    expect(first.postedRpcRequests()).toEqual([]);
    expect(first.webviewShape.$setState).not.toHaveBeenCalled();
    expect(second.webviewShape.$setState).toHaveBeenCalledTimes(1);

    await commitGraph.openSearchBox();
    expect(first.webviewShape.$openSearchBox).not.toHaveBeenCalled();
    expect(second.webviewShape.$openSearchBox).toHaveBeenCalledTimes(1);
  });

  it('reattaches cleanly when a new webview is resolved after the previous one was disposed', async () => {
    const first = await openWebview();
    first.dispose();
    first.view.webview.postedMessages.length = 0;

    await jj('describe', '-m', 'while detached');
    await api.refresh();

    const second = await openWebview();
    expect(
      second.states[0].states[0].commits.some(
        (c) => c.shortDescription === 'while detached',
      ),
    ).toBeTrue();

    const secondStatePromise = second.nextState();
    await jj('describe', '-m', 'after reattach');
    await api.refresh();
    const updatedState = await secondStatePromise;

    expect(
      updatedState.states[0].commits.some(
        (c) => c.shortDescription === 'after reattach',
      ),
    ).toBeTrue();
    expect(first.postedRpcRequests()).toEqual([]);
  });

  it('clears webviewApi on ExtensionShapeImpl.dispose and ignores late webview attachment', async () => {
    const first = await openWebview();
    first.view.webview.postedMessages.length = 0;
    first.webviewShape.$openSearchBox.calls.reset();

    commitGraph.dispose();

    await commitGraph.openSearchBox();
    expect(first.webviewShape.$openSearchBox).not.toHaveBeenCalled();
    expect(first.postedRpcRequests()).toEqual([]);

    const late = await openWebview();
    await commitGraph.openSearchBox();
    expect(late.webviewShape.$setState).not.toHaveBeenCalled();
    expect(late.webviewShape.$openSearchBox).not.toHaveBeenCalled();
  });
});

describe('ExtensionShapeImpl error handling', () => {
  let logger: jasmine.SpyObj<Logger>;
  let onStateChangedEmitter: vscode.EventEmitter<void>;
  let onConverterChangedEmitter: vscode.EventEmitter<void>;
  let getRepoState: jasmine.Spy<() => Promise<RepoState>>;
  let controller: ExtensionShapeImpl;

  function flushMicrotasks(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  beforeEach(() => {
    installVscode();
    logger = jasmine.createSpyObj<Logger>('Logger', ['info', 'error']);
    setGlobalLogger(logger);
    onStateChangedEmitter = new vscode.EventEmitter<void>();
    onConverterChangedEmitter = new vscode.EventEmitter<void>();
    const initialRepoState: RepoState = {
      opHead: new OperationId('op-1'),
      commits: [],
      conflictedFiles: [],
    };
    getRepoState = jasmine
      .createSpy('getRepoState')
      .and.resolveTo(initialRepoState);
    const fakeApi: Api = {
      onStateChanged: onStateChangedEmitter.event,
      waitUntilInitialized: async () => {},
      getRepoState,
      getRepoAndWorkingCopyState: () => ({
        repoState: initialRepoState,
        snapshotNumber: 0,
      }),
      readFileAtCommit: async () => undefined,
      readFileById: async () => new Uint8Array(),
    };
    const converter = new StateConverter();
    Object.defineProperty(converter, 'onDidChange', {
      value: onConverterChangedEmitter.event,
    });
    controller = new ExtensionShapeImpl(fakeApi, converter);
  });

  afterEach(() => {
    controller.dispose();
    onStateChangedEmitter.dispose();
    onConverterChangedEmitter.dispose();
    removeFocusModeConfigCache();
    removeGlobalLogger();
  });

  it('catches and logs getRepoState rejections across all event listeners when active', async () => {
    await flushMicrotasks();
    logger.error.calls.reset();

    getRepoState.and.callFake(() => Promise.reject(new Error('state failure')));

    fakeVscode().workspace.onDidChangeConfigurationEmitter.fire({
      affectsConfiguration: (section) => section === 'jj.graph.showChangeId',
    });
    getFocusModeConfigCache().update(true);
    onStateChangedEmitter.fire();
    onConverterChangedEmitter.fire();
    await flushMicrotasks();

    expect(logger.error).toHaveBeenCalledTimes(4);
  });

  it('ignores getRepoState rejections triggered before dispose settles', async () => {
    await flushMicrotasks();
    logger.error.calls.reset();

    let rejectRepoState!: (err: Error) => void;
    getRepoState.and.callFake(
      () =>
        new Promise<RepoState>((_, reject) => {
          rejectRepoState = reject;
        }),
    );

    onStateChangedEmitter.fire();
    controller.dispose();
    rejectRepoState(new Error('ApiImpl has been disposed'));
    await flushMicrotasks();

    expect(logger.error).not.toHaveBeenCalled();
  });

  it('ignores in-flight webview $setState rejection after webview closes', async () => {
    await flushMicrotasks();
    logger.error.calls.reset();

    let rejectSetState!: (err: Error) => void;
    const webviewApi = jasmine.createSpyObj<WebviewShape>('WebviewShape', [
      '$setState',
      '$openSearchBox',
    ]);
    webviewApi.$setState.and.callFake(
      () =>
        new Promise<void>((_, reject) => {
          rejectSetState = reject;
        }),
    );
    controller.setWebviewShape(webviewApi);

    onStateChangedEmitter.fire();
    await flushMicrotasks();
    expect(webviewApi.$setState).toHaveBeenCalledTimes(1);

    controller.clearWebviewShape(webviewApi);
    rejectSetState(new Error('RPC channel disposed'));
    await flushMicrotasks();

    expect(logger.error).not.toHaveBeenCalled();
  });
});
