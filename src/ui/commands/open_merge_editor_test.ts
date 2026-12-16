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
import {run} from './open_merge_editor';

const WORKSPACE_ROOT = '/workspace/root';

function mergeEditorOptions(uri: vscode.Uri) {
  return {
    base: uri.with({
      scheme: 'jj-file-id',
      path: uri.path,
      query: 'fileId=base',
    }),
    input1: {
      uri: uri.with({
        scheme: 'jj-file-id',
        path: uri.path,
        query: 'fileId=incoming',
      }),
      title: 'Incoming',
    },
    input2: {
      uri: uri.with({
        scheme: 'jj-file-id',
        path: uri.path,
        query: 'fileId=current',
      }),
      title: 'Current',
    },
    output: uri,
  };
}

describe('open_merge_editor', () => {
  let logger: jasmine.SpyObj<Logger>;
  let executeCommandSpy: jasmine.Spy;
  let api: jasmine.SpyObj<Api>;
  let repoState: {
    opHead: OperationId;
    commits: ReturnType<typeof fakeCommit>[];
    conflictedFiles: CommitFile[];
  };
  let workspacePath: string;
  let uri: vscode.Uri;
  let resource: ResourceState;

  beforeEach(() => {
    installVscode();
    jasmine.addCustomEqualityTester((a, b) =>
      a instanceof vscode.Uri && b instanceof vscode.Uri
        ? a.toString() === b.toString()
        : undefined,
    );
    fakeVscode().workspace.workspaceFolders = [
      {uri: vscode.Uri.file(WORKSPACE_ROOT), name: 'root', index: 0},
    ];
    logger = jasmine.createSpyObj<Logger>('Logger', ['info', 'error']);
    setGlobalLogger(logger);

    vscode.commands.registerCommand('_open.mergeEditor', () => {});
    executeCommandSpy = spyOn(
      vscode.commands,
      'executeCommand',
    ).and.callThrough();

    workspacePath = 'dir/file1';
    uri = vscode.Uri.file(`${WORKSPACE_ROOT}/${workspacePath}`);
    resource = new ResourceState(
      {
        path: workspacePath,
        modificationType: ModificationType.CONFLICTED,
        mergedFileMetadata: Merge.fromResolved(undefined),
      },
      fakeCommit({id: new CommitId('commit1')}),
    );
    repoState = {
      opHead: new OperationId('opHead'),
      commits: [fakeCommit({id: new CommitId('commit1'), active: true})],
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

  function setTwoSidedConflict() {
    repoState.conflictedFiles = [
      {
        path: workspacePath,
        modificationType: ModificationType.CONFLICTED,
        mergedFileMetadata: Merge.fromAddsAndRemoves(
          [{fileId: new FileId('current')}, {fileId: new FileId('incoming')}],
          [{fileId: new FileId('base')}],
        ),
      },
    ];
  }

  it('fails when there is no active tab or arguments', async () => {
    fakeVscode().window.tabGroups.activeTabGroup = {
      activeTab: {input: undefined} as vscode.Tab,
    };

    await expectAsync(run(api, [])).toBeRejectedWithError(
      /Unable to find uri for merge editor/,
    );
  });

  it('fails when called with multiple arguments', async () => {
    await expectAsync(run(api, [resource, resource])).toBeRejectedWithError(
      /one conflicted file at a time/,
    );
  });

  it('fails when file has no merge conflict', async () => {
    repoState.conflictedFiles = [];
    await expectAsync(run(api, [resource])).toBeRejectedWithError(
      /File at path dir\/file1 doesn't have a merge conflict/,
    );
  });

  it('shows info message when file has more than 2 sides', async () => {
    repoState.conflictedFiles = [
      {
        path: workspacePath,
        modificationType: ModificationType.CONFLICTED,
        mergedFileMetadata: Merge.fromAddsAndRemoves(
          [
            {fileId: new FileId('side1')},
            {fileId: new FileId('side2')},
            {fileId: new FileId('side3')},
          ],
          [{fileId: new FileId('base1')}, {fileId: new FileId('base2')}],
        ),
      },
    ];

    await expectAsync(run(api, [resource])).toBeResolved();

    expect(fakeVscode().window.showInformationMessage).toHaveBeenCalledWith(
      'Merge editor is not supported for conflicts with more than 2 sides.',
      {},
    );
  });

  it('opens merge editor with ResourceState', async () => {
    setTwoSidedConflict();

    await expectAsync(run(api, [resource])).toBeResolved();

    expect(executeCommandSpy).toHaveBeenCalledWith(
      '_open.mergeEditor',
      mergeEditorOptions(uri),
    );
  });

  it('opens merge editor with vscode.Uri', async () => {
    setTwoSidedConflict();

    await expectAsync(run(api, [uri])).toBeResolved();

    expect(executeCommandSpy).toHaveBeenCalledWith(
      '_open.mergeEditor',
      mergeEditorOptions(uri),
    );
  });

  it('opens merge editor with active tab', async () => {
    setTwoSidedConflict();
    fakeVscode().window.tabGroups.activeTabGroup = {
      activeTab: {
        input: new vscode.TabInputText(uri),
      } as vscode.Tab,
    };

    await expectAsync(run(api, [])).toBeResolved();

    expect(executeCommandSpy).toHaveBeenCalledWith(
      '_open.mergeEditor',
      mergeEditorOptions(uri),
    );
  });

  it('uses empty file system URI when base is absent (add/add conflict)', async () => {
    repoState.conflictedFiles = [
      {
        path: workspacePath,
        modificationType: ModificationType.CONFLICTED,
        mergedFileMetadata: Merge.fromAddsAndRemoves(
          [{fileId: new FileId('current')}, {fileId: new FileId('incoming')}],
          [undefined],
        ),
      },
    ];

    await expectAsync(run(api, [resource])).toBeResolved();

    expect(executeCommandSpy).toHaveBeenCalledWith(
      '_open.mergeEditor',
      jasmine.objectContaining({
        base: vscode.Uri.from({scheme: 'jj-empty-file-system', path: '/'}),
      }),
    );
  });

  it('deletes file when user chooses Delete in modify/delete conflict dialog', async () => {
    repoState.conflictedFiles = [
      {
        path: workspacePath,
        modificationType: ModificationType.CONFLICTED,
        mergedFileMetadata: Merge.fromAddsAndRemoves(
          [undefined, {fileId: new FileId('modified')}],
          [{fileId: new FileId('base')}],
        ),
      },
    ];
    const deleteSpy = spyOn(vscode.workspace.fs, 'delete');
    fakeVscode().window.showWarningMessage.and.resolveTo('Delete');

    await expectAsync(run(api, [resource])).toBeResolved();

    expect(fakeVscode().window.showWarningMessage).toHaveBeenCalled();
    expect(deleteSpy).toHaveBeenCalledOnceWith(uri);
  });

  it('writes kept content when user chooses Keep in modify/delete conflict dialog', async () => {
    const content = new Uint8Array([1, 2, 3]);
    api.readFileById.and.resolveTo(content);
    repoState.conflictedFiles = [
      {
        path: workspacePath,
        modificationType: ModificationType.CONFLICTED,
        mergedFileMetadata: Merge.fromAddsAndRemoves(
          [undefined, {fileId: new FileId('modified')}],
          [{fileId: new FileId('base')}],
        ),
      },
    ];
    const writeFileSpy = spyOn(vscode.workspace.fs, 'writeFile');
    fakeVscode().window.showWarningMessage.and.resolveTo('Keep');

    await expectAsync(run(api, [resource])).toBeResolved();

    expect(api.readFileById).toHaveBeenCalledOnceWith(
      new FileId('modified'),
      workspacePath,
    );
    expect(writeFileSpy).toHaveBeenCalledOnceWith(uri, content);
  });
});
