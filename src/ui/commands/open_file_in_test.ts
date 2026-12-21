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
import {CommitId, ModificationType} from '../../api/api';
import {Logger} from '../../logging/logger';
import {removeGlobalLogger, setGlobalLogger} from '../../logging/logging';
import {fakeCommit} from '../../testing/fakes';
import {fakeVscode, installVscode} from '../../testing/install_vscode';
import {Merge} from '../../utils/merge';
import {ResourceState} from '../working_copy/resource_state';
import {run} from './open_file_in';

function makeResourceState(path: string, active = false): ResourceState {
  return new ResourceState(
    {
      path,
      modificationType: ModificationType.MODIFIED,
      mergedFileMetadata: Merge.fromResolved(undefined),
    },
    fakeCommit({
      id: new CommitId('myCommitId'),
      active,
    }),
  );
}

describe('open_file_in', () => {
  let logger: jasmine.SpyObj<Logger>;
  let executeCommandSpy: jasmine.Spy;

  beforeEach(() => {
    installVscode();
    fakeVscode().workspace.workspaceFolders = [
      {uri: vscode.Uri.file('/workspace/root'), name: 'root', index: 0},
    ];
    logger = jasmine.createSpyObj<Logger>('Logger', ['info', 'error']);
    setGlobalLogger(logger);

    vscode.commands.registerCommand('vscode.open', () => {});
    vscode.commands.registerCommand('jj.openDiffForWorkingCopy', () => {});
    vscode.commands.registerCommand('jj.openDiffForCommit', () => {});
    executeCommandSpy = spyOn(
      vscode.commands,
      'executeCommand',
    ).and.callThrough();
  });

  afterEach(() => {
    removeGlobalLogger();
  });

  it('shows error for symbolic link', async () => {
    const resourceState = makeResourceState('dir/mysymlink');
    spyOn(vscode.workspace.fs, 'stat').and.resolveTo({
      type: vscode.FileType.SymbolicLink,
      ctime: 0,
      mtime: 0,
      size: 0,
    });

    await run(resourceState);

    expect(fakeVscode().window.showErrorMessage).toHaveBeenCalledOnceWith(
      'Unable to open mysymlink: file is a symbolic link',
      jasmine.anything(),
    );
    expect(executeCommandSpy).not.toHaveBeenCalled();
  });

  it('opens diff for working copy when openFileIn is diffEditor and commit is active', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('openFileIn', 'diffEditor');
    const resourceState = makeResourceState('dir/path.txt', /* active= */ true);

    await run(resourceState);

    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'jj.openDiffForWorkingCopy',
      jasmine.objectContaining({path: resourceState.resourceUri.path}),
    );
  });

  it('opens diff for commit when openFileIn is diffEditor and commit is not active', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('openFileIn', 'diffEditor');
    const resourceState = makeResourceState(
      'dir/path.txt',
      /* active= */ false,
    );

    await run(resourceState);

    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'jj.openDiffForCommit',
      resourceState,
    );
  });

  it('opens with vscode.open by default', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('openFileIn', 'codeEditor');
    const resourceState = makeResourceState(
      'dir/path.txt',
      /* active= */ false,
    );

    await run(resourceState);

    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.open',
      jasmine.objectContaining({path: resourceState.resourceUri.path}),
    );
  });

  it('logs and swallows command execution errors', async () => {
    executeCommandSpy.and.rejectWith(new Error('open failed'));
    const resourceState = makeResourceState('dir/path.txt');

    await expectAsync(run(resourceState)).toBeResolved();
    expect(logger.error).toHaveBeenCalled();
  });
});
