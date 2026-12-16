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
  CommitFile,
  CommitId,
  FileId,
  FileMetadata,
  ModificationType,
  OperationId,
  RepoState,
} from '../../api/api';
import {Logger} from '../../logging/logger';
import {removeGlobalLogger, setGlobalLogger} from '../../logging/logging';
import {fakeCommit} from '../../testing/fakes';
import {fakeVscode, installVscode} from '../../testing/install_vscode';
import {Merge} from '../../utils/merge';
import {ResourceState} from '../working_copy/resource_state';
import {run} from './open_file_in';

const conflictedMetadata: Merge<FileMetadata | undefined> =
  Merge.fromAlternatingAddsAndRemoves([
    {fileId: new FileId('id-1')},
    {fileId: new FileId('id-2')},
    {fileId: new FileId('id-3')},
  ]);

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
  let api: jasmine.SpyObj<Api>;
  let repoState: {
    opHead: OperationId;
    commits: ReturnType<typeof fakeCommit>[];
    conflictedFiles: CommitFile[];
  };

  function addConflictedFile(): ResourceState {
    const file: CommitFile = {
      path: 'path/to/file',
      modificationType: ModificationType.CONFLICTED,
      mergedFileMetadata: conflictedMetadata,
    };
    repoState.conflictedFiles = [file];
    return new ResourceState(
      file,
      fakeCommit({id: new CommitId('myCommitId')}),
    );
  }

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
    vscode.commands.registerCommand('jj.openMergeEditor', () => {});
    executeCommandSpy = spyOn(
      vscode.commands,
      'executeCommand',
    ).and.callThrough();

    repoState = {
      opHead: new OperationId('opHead'),
      commits: [fakeCommit({id: new CommitId('myCommitId'), active: true})],
      conflictedFiles: [],
    };
    api = jasmine.createSpyObj<Api>('Api', [
      'waitUntilInitialized',
      'getRepoState',
      'getRepoAndWorkingCopyState',
      'readFileAtCommit',
      'readFileById',
    ]);
    api.getRepoState.and.callFake(async (): Promise<RepoState> => repoState);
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

    await run(api, resourceState);

    expect(fakeVscode().window.showErrorMessage).toHaveBeenCalledOnceWith(
      'Unable to open mysymlink: file is a symbolic link',
      jasmine.anything(),
    );
    expect(executeCommandSpy).not.toHaveBeenCalled();
  });

  it('opens merge editor when jj.mergeEditor is true even if git.mergeEditor is false', async () => {
    await vscode.workspace.getConfiguration('jj').update('mergeEditor', true);
    await vscode.workspace.getConfiguration('git').update('mergeEditor', false);
    const resourceState = addConflictedFile();

    await run(api, resourceState);

    expect(executeCommandSpy).toHaveBeenCalledWith(
      'jj.openMergeEditor',
      jasmine.objectContaining({path: resourceState.resourceUri.path}),
    );
  });

  it('does not open merge editor when jj.mergeEditor is false even if git.mergeEditor is true', async () => {
    await vscode.workspace.getConfiguration('jj').update('mergeEditor', false);
    await vscode.workspace.getConfiguration('git').update('mergeEditor', true);
    const resourceState = addConflictedFile();

    await run(api, resourceState);

    expect(executeCommandSpy).toHaveBeenCalledWith(
      'vscode.open',
      jasmine.objectContaining({path: resourceState.resourceUri.path}),
    );
    expect(executeCommandSpy).not.toHaveBeenCalledWith(
      'jj.openMergeEditor',
      jasmine.anything(),
    );
  });

  it('opens merge editor when jj.mergeEditor is auto and git.mergeEditor is true', async () => {
    await vscode.workspace.getConfiguration('jj').update('mergeEditor', 'auto');
    await vscode.workspace.getConfiguration('git').update('mergeEditor', true);
    const resourceState = addConflictedFile();

    await run(api, resourceState);

    expect(executeCommandSpy).toHaveBeenCalledWith(
      'jj.openMergeEditor',
      jasmine.objectContaining({path: resourceState.resourceUri.path}),
    );
  });

  it('does not open merge editor when jj.mergeEditor is auto and git.mergeEditor is false', async () => {
    await vscode.workspace.getConfiguration('jj').update('mergeEditor', 'auto');
    await vscode.workspace.getConfiguration('git').update('mergeEditor', false);
    const resourceState = addConflictedFile();

    await run(api, resourceState);

    expect(executeCommandSpy).toHaveBeenCalledWith(
      'vscode.open',
      jasmine.objectContaining({path: resourceState.resourceUri.path}),
    );
    expect(executeCommandSpy).not.toHaveBeenCalledWith(
      'jj.openMergeEditor',
      jasmine.anything(),
    );
  });

  it('reads git.mergeEditor when jj.mergeEditor is unset', async () => {
    await vscode.workspace.getConfiguration('git').update('mergeEditor', true);
    const resourceState = addConflictedFile();

    await run(api, resourceState);

    expect(executeCommandSpy).toHaveBeenCalledWith(
      'jj.openMergeEditor',
      jasmine.objectContaining({path: resourceState.resourceUri.path}),
    );
  });

  it('does not open merge editor when jj.mergeEditor and git.mergeEditor are unset', async () => {
    const resourceState = addConflictedFile();

    await run(api, resourceState);

    expect(executeCommandSpy).toHaveBeenCalledWith(
      'vscode.open',
      jasmine.objectContaining({path: resourceState.resourceUri.path}),
    );
    expect(executeCommandSpy).not.toHaveBeenCalledWith(
      'jj.openMergeEditor',
      jasmine.anything(),
    );
  });

  it('uses custom isAutoMergeEditorEnabled fallback when jj.mergeEditor is auto', async () => {
    await vscode.workspace.getConfiguration('jj').update('mergeEditor', 'auto');
    await vscode.workspace.getConfiguration('git').update('mergeEditor', false);
    const resourceState = addConflictedFile();

    await run(api, resourceState, () => true);

    expect(executeCommandSpy).toHaveBeenCalledWith(
      'jj.openMergeEditor',
      jasmine.objectContaining({path: resourceState.resourceUri.path}),
    );
  });

  it('does not open merge editor if the conflict is resolved in the working copy', async () => {
    await vscode.workspace.getConfiguration('jj').update('mergeEditor', true);
    const resourceState = new ResourceState(
      {
        path: 'path/to/file',
        modificationType: ModificationType.CONFLICTED,
        mergedFileMetadata: conflictedMetadata,
      },
      fakeCommit({id: new CommitId('myCommitId')}),
    );

    await run(api, resourceState);

    expect(executeCommandSpy).toHaveBeenCalledWith(
      'vscode.open',
      jasmine.objectContaining({path: resourceState.resourceUri.path}),
    );
    expect(executeCommandSpy).not.toHaveBeenCalledWith(
      'jj.openMergeEditor',
      jasmine.anything(),
    );
  });

  it('opens diff for working copy when openFileIn is diffEditor and commit is active', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('openFileIn', 'diffEditor');
    const resourceState = makeResourceState('dir/path.txt', /* active= */ true);

    await run(api, resourceState);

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

    await run(api, resourceState);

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

    await run(api, resourceState);

    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.open',
      jasmine.objectContaining({path: resourceState.resourceUri.path}),
    );
  });

  it('logs and swallows command execution errors', async () => {
    executeCommandSpy.and.rejectWith(new Error('open failed'));
    const resourceState = makeResourceState('dir/path.txt');

    await expectAsync(run(api, resourceState)).toBeResolved();
    expect(logger.error).toHaveBeenCalled();
  });
});
