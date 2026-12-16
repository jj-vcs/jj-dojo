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
  CommitId,
  ModificationType,
  OperationId,
  RepoState,
} from '../../api/api';
import {Logger} from '../../logging/logger';
import {removeGlobalLogger, setGlobalLogger} from '../../logging/logging';
import {fakeCommit} from '../../testing/fakes';
import {fakeVscode, installVscode} from '../../testing/install_vscode';
import {dispose} from '../../utils/dispose';
import {Merge} from '../../utils/merge';
import {ResourceState} from '../working_copy/resource_state';
import {registerBaseCommands} from './registry';

describe('registerBaseCommands', () => {
  let logger: jasmine.SpyObj<Logger>;
  let api: jasmine.SpyObj<Api>;
  let disposables: vscode.Disposable[];

  beforeEach(() => {
    installVscode();
    jasmine.addCustomEqualityTester((a, b) =>
      a instanceof vscode.Uri && b instanceof vscode.Uri
        ? a.toString() === b.toString()
        : undefined,
    );
    fakeVscode().workspace.workspaceFolders = [
      {uri: vscode.Uri.file('/workspace/root'), name: 'root', index: 0},
    ];
    logger = jasmine.createSpyObj<Logger>('Logger', ['info', 'error']);
    setGlobalLogger(logger);

    const wcCommit = fakeCommit({
      id: new CommitId('wcCommit'),
      active: true,
      displayId: 'wc',
    });
    const repoState: RepoState = {
      opHead: new OperationId('opHead'),
      commits: [wcCommit],
      conflictedFiles: [],
    };
    api = jasmine.createSpyObj<Api>('Api', [
      'waitUntilInitialized',
      'getRepoState',
      'getRepoAndWorkingCopyState',
      'readFileAtCommit',
      'readFileById',
    ]);
    api.getRepoState.and.resolveTo(repoState);

    vscode.commands.registerCommand('vscode.open', () => {});
    vscode.commands.registerCommand('vscode.diff', () => {});
    vscode.commands.registerCommand('vscode.changes', () => {});

    disposables = registerBaseCommands(api, () => undefined);
  });

  afterEach(() => {
    dispose(disposables);
    removeGlobalLogger();
  });

  it('registers and disposes base file/diff commands', () => {
    const commands = fakeVscode().commands.commands;
    expect(commands.has('jj.copyFilePath')).toBeTrue();
    expect(commands.has('jj.openDiffForCommit')).toBeTrue();
    expect(commands.has('jj.openDiffForWorkingCopy')).toBeTrue();
    expect(commands.has('jj.openDiffsForWorkingCopy')).toBeTrue();
    expect(commands.has('jj.graph.openDiffs')).toBeTrue();
    expect(commands.has('jj.openFile')).toBeTrue();
    expect(commands.has('jj.openFileIn')).toBeTrue();
    expect(commands.has('jj.openMergeEditor')).toBeTrue();
    expect(commands.has('jj.includeParentInWorkingCopyDiffs')).toBeTrue();
    expect(commands.has('jj.excludeParentInWorkingCopyDiffs')).toBeTrue();
    expect(commands.has('jj.toggleParentInWorkingCopyDiffs')).toBeTrue();

    dispose(disposables);
    disposables = [];

    expect(commands.has('jj.copyFilePath')).toBeFalse();
    expect(commands.has('jj.openDiffForCommit')).toBeFalse();
    expect(commands.has('jj.openDiffForWorkingCopy')).toBeFalse();
    expect(commands.has('jj.openDiffsForWorkingCopy')).toBeFalse();
    expect(commands.has('jj.graph.openDiffs')).toBeFalse();
    expect(commands.has('jj.openFile')).toBeFalse();
    expect(commands.has('jj.openFileIn')).toBeFalse();
    expect(commands.has('jj.openMergeEditor')).toBeFalse();
    expect(commands.has('jj.includeParentInWorkingCopyDiffs')).toBeFalse();
    expect(commands.has('jj.excludeParentInWorkingCopyDiffs')).toBeFalse();
    expect(commands.has('jj.toggleParentInWorkingCopyDiffs')).toBeFalse();
  });

  it('toggles includeParentInWorkingCopyDiffs via registered command', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeParentInWorkingCopyDiffs', false);

    await vscode.commands.executeCommand('jj.toggleParentInWorkingCopyDiffs');

    expect(
      vscode.workspace
        .getConfiguration('jj')
        .get<boolean | string>('includeParentInWorkingCopyDiffs'),
    ).toBeTrue();
  });

  it('routes jj.openFileIn to vscode.open by default', async () => {
    const executeSpy = spyOn(
      vscode.commands,
      'executeCommand',
    ).and.callThrough();
    const resourceState = new ResourceState(
      {
        path: 'a.ts',
        modificationType: ModificationType.MODIFIED,
        mergedFileMetadata: Merge.fromResolved(undefined),
      },
      fakeCommit({id: new CommitId('wcCommit'), active: true}),
    );

    await vscode.commands.executeCommand('jj.openFileIn', resourceState);

    expect(executeSpy).toHaveBeenCalledWith(
      'vscode.open',
      resourceState.resourceUri,
    );
  });
});
