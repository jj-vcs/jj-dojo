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
  Api,
  ChangeId,
  Commit,
  CommitId,
  OperationId,
  RepoState,
} from '../api/api';
import {Logger} from '../logging/logger';
import {removeGlobalLogger, setGlobalLogger} from '../logging/logging';
import {fakeCommit} from '../testing/fakes';
import {fakeVscode, installVscode} from '../testing/install_vscode';
import {FileDecorationProvider} from './file_decoration/file_decoration_provider';
import {JjUiBase} from './ui';
import {WorkingCopy} from './working_copy/working_copy';

describe('JjUiBase', () => {
  let logger: jasmine.SpyObj<Logger>;
  let onStateChangedEmitter: vscode.EventEmitter<void>;
  let onSelectedCommitChangedEmitter: vscode.EventEmitter<Commit | undefined>;
  let getRepoState: jasmine.Spy<() => Promise<RepoState>>;
  let ui: JjUiBase | undefined;

  function flushMicrotasks(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  function makeRepoState(): RepoState {
    return {
      opHead: new OperationId('op-1'),
      commits: [
        fakeCommit({
          id: new CommitId('aaaa'),
          changeId: new ChangeId('ch-a'),
          active: true,
        }),
      ],
      conflictedFiles: [],
    };
  }

  function createFakeApi(): Api {
    return {
      onStateChanged: onStateChangedEmitter.event,
      waitUntilInitialized: async () => {},
      getRepoState,
      getRepoAndWorkingCopyState: () => ({
        repoState: makeRepoState(),
        snapshotNumber: 0,
      }),
      readFileAtCommit: async () => undefined,
      readFileById: async () => new Uint8Array(),
    };
  }

  beforeEach(() => {
    installVscode();
    logger = jasmine.createSpyObj<Logger>('Logger', ['info', 'error']);
    setGlobalLogger(logger);
    onStateChangedEmitter = new vscode.EventEmitter<void>();
    onSelectedCommitChangedEmitter = new vscode.EventEmitter<
      Commit | undefined
    >();
    getRepoState = jasmine.createSpy('getRepoState');
    ui = undefined;
  });

  afterEach(() => {
    ui?.dispose();
    onStateChangedEmitter.dispose();
    onSelectedCommitChangedEmitter.dispose();
    removeGlobalLogger();
  });

  it('ignores getRepoState rejections after dispose', async () => {
    const rejectors: Array<(err: Error) => void> = [];
    getRepoState.and.callFake(
      () =>
        new Promise<RepoState>((_, reject) => {
          rejectors.push(reject);
        }),
    );

    ui = new JjUiBase(createFakeApi(), onSelectedCommitChangedEmitter.event);
    expect(rejectors.length).toBeGreaterThanOrEqual(2);
    ui.dispose();
    for (const reject of rejectors) {
      reject(new Error('ApiImpl has been disposed'));
    }
    await flushMicrotasks();

    expect(logger.error).not.toHaveBeenCalled();
  });

  it('skips workingCopy.update if disposed while getRepoState is pending', async () => {
    const resolvers: Array<(state: RepoState) => void> = [];
    getRepoState.and.callFake(
      () =>
        new Promise<RepoState>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const updateSpy = spyOn(WorkingCopy.prototype, 'update').and.resolveTo();
    const decorationSpy = spyOn(FileDecorationProvider.prototype, 'update');

    ui = new JjUiBase(createFakeApi(), onSelectedCommitChangedEmitter.event);
    expect(resolvers.length).toBeGreaterThanOrEqual(2);
    ui.dispose();
    for (const resolve of resolvers) {
      resolve(makeRepoState());
    }
    await flushMicrotasks();

    expect(updateSpy).not.toHaveBeenCalled();
    expect(decorationSpy).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('catches and logs updateWorkingCopy rejections when active', async () => {
    getRepoState.and.resolveTo(makeRepoState());
    spyOn(WorkingCopy.prototype, 'update').and.callFake(() =>
      Promise.reject(new Error('update failed')),
    );

    ui = new JjUiBase(createFakeApi(), onSelectedCommitChangedEmitter.event);
    await flushMicrotasks();
    expect(logger.error).toHaveBeenCalledTimes(1);

    onStateChangedEmitter.fire();
    await flushMicrotasks();
    expect(logger.error).toHaveBeenCalledTimes(2);
  });

  it('registers FileDecorationProvider and base SCM commands', () => {
    getRepoState.and.resolveTo(makeRepoState());
    ui = new JjUiBase(createFakeApi(), onSelectedCommitChangedEmitter.event);

    expect(
      fakeVscode().window.registerFileDecorationProvider,
    ).toHaveBeenCalledTimes(1);
    expect(fakeVscode().commands.commands.has('jj.openFileIn')).toBeTrue();
    expect(fakeVscode().commands.commands.has('jj.copyFilePath')).toBeTrue();
    expect(
      fakeVscode().commands.commands.has('jj.openDiffForCommit'),
    ).toBeTrue();

    ui.dispose();
    ui = undefined;

    expect(fakeVscode().commands.commands.has('jj.openFileIn')).toBeFalse();
    expect(fakeVscode().commands.commands.has('jj.copyFilePath')).toBeFalse();
    expect(
      fakeVscode().commands.commands.has('jj.openDiffForCommit'),
    ).toBeFalse();
  });
});
