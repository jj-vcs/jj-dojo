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
import {Api, ChangeId, CommitId, OperationId, RepoState} from '../../api/api';
import {FakeEventEmitter, fakeCommit} from '../../testing/fakes';
import {installVscode} from '../../testing/install_vscode';
import {WebviewShape} from '../commit_graph/api/webview_shape';
import {ExtensionShapeImpl} from './extension_shape_impl';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

function createFakeApi(getRepoState: () => Promise<RepoState>): {
  api: Api;
  onStateChanged: FakeEventEmitter<void>;
} {
  const onStateChanged = new FakeEventEmitter<void>();
  return {
    onStateChanged,
    api: {
      onStateChanged: onStateChanged.event,
      waitUntilInitialized: async () => {},
      getRepoState,
      getRepoAndWorkingCopyState: () => undefined,
      readFileAtCommit: async () => undefined,
      readFileById: async () => new Uint8Array(),
    },
  };
}

function createWebviewSpy(): jasmine.SpyObj<WebviewShape> {
  const spy = jasmine.createSpyObj<WebviewShape>('WebviewShape', [
    '$setState',
    '$openSearchBox',
  ]);
  spy.$setState.and.resolveTo();
  spy.$openSearchBox.and.resolveTo();
  return spy;
}

describe('ExtensionShapeImpl', () => {
  const baseCommit = fakeCommit({
    id: new CommitId('aaaa'),
    changeId: new ChangeId('base'),
    childIds: [new CommitId('bbbb'), new CommitId('dddd')],
    isImmutable: true,
    hasElidedParent: true,
  });
  const wcCommit = fakeCommit({
    id: new CommitId('bbbb'),
    changeId: new ChangeId('wc'),
    parentIds: [new CommitId('aaaa')],
    active: true,
  });
  const trunkCommit = fakeCommit({
    id: new CommitId('cccc'),
    changeId: new ChangeId('trunk'),
    indirectParentIds: [new CommitId('aaaa')],
    isImmutable: true,
  });
  const featureACommit = fakeCommit({
    id: new CommitId('dddd'),
    changeId: new ChangeId('feat-a'),
    parentIds: [new CommitId('aaaa')],
  });
  const featureBCommit = fakeCommit({
    id: new CommitId('eeee'),
    changeId: new ChangeId('feat-b'),
    parentIds: [new CommitId('aaaa')],
  });

  let currentState: RepoState;
  let onStateChanged: FakeEventEmitter<void>;
  let controller: ExtensionShapeImpl;
  let webviewApi: jasmine.SpyObj<WebviewShape>;

  beforeEach(async () => {
    installVscode();
    currentState = {
      opHead: new OperationId('op-1'),
      commits: [
        baseCommit,
        wcCommit,
        trunkCommit,
        featureACommit,
        featureBCommit,
      ],
      conflictedFiles: [],
    };
    const fake = createFakeApi(async () => currentState);
    onStateChanged = fake.onStateChanged;
    controller = new ExtensionShapeImpl(fake.api);
    webviewApi = createWebviewSpy();
    controller.setWebviewShape(webviewApi);
    await controller.$webviewReady();
  });

  afterEach(() => {
    controller.dispose();
  });

  it('ignores clicks on current and retired elided rows', async () => {
    await controller.$onClick(undefined, 'dddd', false, false);
    webviewApi.$setState.calls.reset();

    await controller.$onClick(undefined, 'elided:aaaa:cccc', false, false);
    await controller.$onClick(undefined, 'elided:terminal', false, false);
    await controller.$onClick(undefined, 'elided:stale:hash', true, false);

    expect([...controller.getMultiSelected()].map((id) => id.hex)).toEqual([
      'dddd',
    ]);
    expect(controller.getSelectedCommit()?.id.hex).toBe('dddd');
    expect(webviewApi.$setState).not.toHaveBeenCalled();
  });

  it('filters current and retired elided hashes out of reported order and adjusts wcCommitIndex', async () => {
    await controller.$informNewOrder(undefined, {
      childrenOrder: [],
      topToBottomOrder: [
        'cccc',
        'elided:aaaa:cccc',
        'elided:stale:hash',
        'bbbb',
        'aaaa',
        'elided:terminal',
      ],
      wcCommitIndex: 3,
    });

    const commits = [trunkCommit, baseCommit, wcCommit];
    controller.getCommitOrderManager().sortCommits(commits);
    expect(commits.map((c) => c.id.hex)).toEqual(['bbbb', 'aaaa', 'cccc']);

    // Shift-clicking across the bridging node only selects real commits.
    await controller.$onClick(undefined, 'cccc', false, false);
    await controller.$onClick(undefined, 'aaaa', false, true);
    expect([...controller.getMultiSelected()].map((id) => id.hex)).toEqual([
      'cccc',
      'bbbb',
      'aaaa',
    ]);
  });

  it('handles empty state and states without an active working copy commit', async () => {
    await controller.$onClick(undefined, 'dddd', false, false);
    expect(controller.getSelectedCommit()?.id.hex).toBe('dddd');

    currentState = {
      opHead: new OperationId('op-2'),
      commits: [featureACommit, trunkCommit],
      conflictedFiles: [],
    };
    onStateChanged.fire();
    await controller.$webviewReady();

    expect(controller.getSelectedCommit()).toBeUndefined();
    await controller.$informNewOrder(undefined, {
      childrenOrder: [],
      topToBottomOrder: ['cccc', 'dddd'],
      wcCommitIndex: -1,
    });
    const ordered = [featureACommit, trunkCommit];
    controller.getCommitOrderManager().sortCommits(ordered);
    expect(ordered.map((c) => c.id.hex)).toEqual(['cccc', 'dddd']);

    await expectAsync(
      controller.$informNewOrder(undefined, {
        childrenOrder: [],
        topToBottomOrder: [],
        wcCommitIndex: -1,
      }),
    ).toBeResolved();
  });

  it('does not leave evicted clicked commits selected and refreshes the webview', async () => {
    await controller.$onClick(undefined, 'dddd', false, false);
    currentState = {
      opHead: new OperationId('op-2'),
      commits: [baseCommit, wcCommit, featureACommit],
      conflictedFiles: [],
    };
    webviewApi.$setState.calls.reset();

    await expectAsync(
      controller.$onClick(undefined, 'eeee', false, false),
    ).toBeRejectedWithError(/Commit eeee not found/);

    expect([...controller.getMultiSelected()].map((id) => id.hex)).toEqual([
      'dddd',
    ]);
    expect(webviewApi.$setState).toHaveBeenCalledTimes(1);
  });

  it('resyncs selectedCommitManager when eviction narrows multi-selection to one commit', async () => {
    await controller.$onClick(undefined, 'dddd', false, false);
    await controller.$onClick(undefined, 'eeee', true, false);
    expect(controller.getSelectedCommit()).toBeUndefined();

    currentState = {
      opHead: new OperationId('op-2'),
      commits: [baseCommit, wcCommit, featureACommit],
      conflictedFiles: [],
    };
    onStateChanged.fire();
    await controller.$webviewReady();

    expect([...controller.getMultiSelected()].map((id) => id.hex)).toEqual([
      'dddd',
    ]);
    expect(controller.getSelectedCommit()?.id.hex).toBe('dddd');
  });

  it('clears webview handle only when matching instance disposes and stops pushing after dispose', async () => {
    const newerWebview = createWebviewSpy();
    controller.setWebviewShape(newerWebview);
    controller.clearWebviewShape(webviewApi);

    await controller.$webviewReady();
    expect(newerWebview.$setState).toHaveBeenCalledTimes(1);

    controller.clearWebviewShape(newerWebview);
    newerWebview.$setState.calls.reset();
    await controller.$webviewReady();
    expect(newerWebview.$setState).not.toHaveBeenCalled();

    controller.setWebviewShape(newerWebview);
    controller.dispose();
    await controller.$webviewReady();
    expect(newerWebview.$setState).not.toHaveBeenCalled();
  });

  it('serializes overlapping state fetches and ignores disposed in-flight calls', async () => {
    const first = deferred<RepoState>();
    const second = deferred<RepoState>();
    const responses = [first.promise, second.promise];
    let callCount = 0;
    const fake = createFakeApi(() => {
      const next = responses[callCount++];
      return next ?? Promise.resolve(currentState);
    });
    const local = new ExtensionShapeImpl(fake.api);
    const localWebview = createWebviewSpy();
    local.setWebviewShape(localWebview);

    const readyPromise = local.$webviewReady();
    const olderState: RepoState = {
      opHead: new OperationId('op-old'),
      commits: [baseCommit, wcCommit],
      conflictedFiles: [],
    };
    const newerState: RepoState = {
      opHead: new OperationId('op-new'),
      commits: [baseCommit, wcCommit, featureACommit],
      conflictedFiles: [],
    };
    second.resolve(newerState);
    first.resolve(olderState);
    await readyPromise;

    const lastCall = localWebview.$setState.calls.mostRecent().args[0];
    expect(lastCall.states[0].commits.map((c) => c.hash)).toContain('dddd');

    const setStateStarted = deferred<void>();
    const pendingPush = deferred<void>();
    localWebview.$setState.and.callFake(() => {
      setStateStarted.resolve();
      return pendingPush.promise;
    });
    const disposedPush = local.$webviewReady();
    await setStateStarted.promise;
    local.clearWebviewShape(localWebview);
    pendingPush.reject(new Error('RPC channel disposed'));
    await expectAsync(disposedPush).toBeResolved();

    const fetchStarted = deferred<void>();
    const pendingAfterDispose = deferred<RepoState>();
    fake.api.getRepoState = () => {
      fetchStarted.resolve();
      return pendingAfterDispose.promise;
    };
    const postDispose = local.$webviewReady();
    await fetchStarted.promise;
    local.dispose();
    pendingAfterDispose.reject(new Error('disposed'));
    await expectAsync(postDispose).toBeResolved();
  });
});
