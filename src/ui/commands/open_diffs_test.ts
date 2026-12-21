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
  CommitFile,
  CommitId,
  ModificationType,
  MutableCommit,
  OperationId,
  RepoState,
} from '../../api/api';
import {Logger} from '../../logging/logger';
import {removeGlobalLogger, setGlobalLogger} from '../../logging/logging';
import {fakeCommit} from '../../testing/fakes';
import {fakeVscode, installVscode} from '../../testing/install_vscode';
import {Merge} from '../../utils/merge';
import {ResourceState} from '../working_copy/resource_state';
import {run} from './open_diffs';

const WORKSPACE_ROOT = '/workspace/root';

function makeCommitFile(path: string): CommitFile {
  return {
    path,
    modificationType: ModificationType.MODIFIED,
    mergedFileMetadata: Merge.fromResolved(undefined),
  };
}

function createResourceGroup(
  id: string,
  label: string,
  resourceStates: vscode.SourceControlResourceState[] = [],
): vscode.SourceControlResourceGroup {
  return {
    id,
    label,
    resourceStates,
    dispose: () => {},
  };
}

describe('open_diffs', () => {
  let logger: jasmine.SpyObj<Logger>;
  let executeCommandSpy: jasmine.Spy;
  let emptyUri: vscode.Uri;
  let wcCommit: MutableCommit;
  let wcParent: MutableCommit;
  let baseCommit: MutableCommit;
  let repoState: {
    opHead: OperationId;
    commits: MutableCommit[];
    conflictedFiles: CommitFile[];
  };
  let api: jasmine.SpyObj<Api>;
  let selectedCommit: Commit | undefined;
  const getSelectedCommit = () => selectedCommit;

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

    emptyUri = vscode.Uri.from({
      scheme: 'jj-empty-file-system',
    });
    vscode.commands.registerCommand('vscode.changes', () => {});
    executeCommandSpy = spyOn(
      vscode.commands,
      'executeCommand',
    ).and.callThrough();

    baseCommit = fakeCommit({
      id: new CommitId('baseCommit'),
      displayId: 'base',
      isImmutable: true,
    });
    wcParent = fakeCommit({
      id: new CommitId('wcParent'),
      parentIds: [baseCommit.id],
      isWorkingCopyParentCommit: true,
      displayId: 'wcParentDisplayId',
      files: [makeCommitFile('dir/wcParent')],
    });
    wcCommit = fakeCommit({
      id: new CommitId('wcCommit'),
      parentIds: [wcParent.id],
      active: true,
      displayId: 'wcDisplayId',
      files: [makeCommitFile('dir/wcCommit')],
    });
    repoState = {
      opHead: new OperationId('opHead'),
      commits: [wcCommit, wcParent, baseCommit],
      conflictedFiles: [],
    };
    selectedCommit = undefined;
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

  it('includes parent files when includeParentInWorkingCopyDiffs is true', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeParentInWorkingCopyDiffs', true);

    await expectAsync(run(api, getSelectedCommit, [])).toBeResolved();

    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.changes',
      'Working Copy',
      [
        [
          emptyUri,
          vscode.Uri.from({
            scheme: 'jj-commits',
            path: `${WORKSPACE_ROOT}/dir/wcCommit`,
            query: 'commitId=wcParent&opId=opHead&showParents',
          }),
          vscode.Uri.file(`${WORKSPACE_ROOT}/dir/wcCommit`),
        ],
        [
          emptyUri,
          vscode.Uri.from({
            scheme: 'jj-commits',
            path: `${WORKSPACE_ROOT}/dir/wcParent`,
            query: 'commitId=wcParent&opId=opHead&showParents',
          }),
          vscode.Uri.file(`${WORKSPACE_ROOT}/dir/wcParent`),
        ],
      ],
    );
  });

  it('excludes parent files when includeParentInWorkingCopyDiffs is false', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeParentInWorkingCopyDiffs', false);

    await expectAsync(run(api, getSelectedCommit, [])).toBeResolved();

    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.changes',
      'Working Copy',
      [
        [
          emptyUri,
          vscode.Uri.from({
            scheme: 'jj-working-copy-parent',
            path: `${WORKSPACE_ROOT}/dir/wcCommit`,
          }),
          vscode.Uri.file(`${WORKSPACE_ROOT}/dir/wcCommit`),
        ],
      ],
    );
  });

  it('includes parent files when includeParentInWorkingCopyDiffs is auto and working copy is empty', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeParentInWorkingCopyDiffs', 'auto');
    wcCommit.files = [];

    await expectAsync(run(api, getSelectedCommit, [])).toBeResolved();

    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.changes',
      'Working Copy',
      [
        [
          emptyUri,
          vscode.Uri.from({
            scheme: 'jj-commits',
            path: `${WORKSPACE_ROOT}/dir/wcParent`,
            query: 'commitId=wcParent&opId=opHead&showParents',
          }),
          vscode.Uri.file(`${WORKSPACE_ROOT}/dir/wcParent`),
        ],
      ],
    );
  });

  it('includes working copy files when diffing parent and includeWorkingCopyInParentDiffs is true', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeWorkingCopyInParentDiffs', true);

    await expectAsync(run(api, getSelectedCommit, ['wcParent'])).toBeResolved();

    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.changes',
      'wcParentDisplayId',
      [
        [
          emptyUri,
          vscode.Uri.from({
            scheme: 'jj-commits',
            path: `${WORKSPACE_ROOT}/dir/wcCommit`,
            query: 'commitId=wcParent&opId=opHead&showParents',
          }),
          vscode.Uri.file(`${WORKSPACE_ROOT}/dir/wcCommit`),
        ],
        [
          emptyUri,
          vscode.Uri.from({
            scheme: 'jj-commits',
            path: `${WORKSPACE_ROOT}/dir/wcParent`,
            query: 'commitId=wcParent&opId=opHead&showParents',
          }),
          vscode.Uri.file(`${WORKSPACE_ROOT}/dir/wcParent`),
        ],
      ],
    );
  });

  it('excludes working copy files when diffing parent and includeWorkingCopyInParentDiffs is false', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeWorkingCopyInParentDiffs', false);

    await expectAsync(run(api, getSelectedCommit, ['wcParent'])).toBeResolved();

    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.changes',
      'wcParentDisplayId',
      [
        [
          emptyUri,
          vscode.Uri.from({
            scheme: 'jj-commits',
            path: `${WORKSPACE_ROOT}/dir/wcParent`,
            query: 'commitId=wcParent&opId=opHead&showParents',
          }),
          vscode.Uri.from({
            scheme: 'jj-commits',
            path: `${WORKSPACE_ROOT}/dir/wcParent`,
            query: 'commitId=wcParent&opId=opHead',
          }),
        ],
      ],
    );
  });

  it('opens diffs for a selected resource group containing ResourceStates', async () => {
    const commit = fakeCommit({
      id: new CommitId('selectedCommit'),
      changeId: new ChangeId('selectedChangeId'),
      displayId: 'selectedDisplayId',
      parentIds: [baseCommit.id],
      files: [makeCommitFile('dir/selectedFile')],
    });
    repoState.commits.push(commit);
    selectedCommit = commit;
    const resourceGroup = createResourceGroup(
      'selected',
      'Changes in selectedDisplayId',
      [new ResourceState(commit.files[0], commit)],
    );

    await expectAsync(
      run(api, getSelectedCommit, [resourceGroup]),
    ).toBeResolved();

    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.changes',
      'selectedDisplayId',
      [
        [
          emptyUri,
          vscode.Uri.from({
            scheme: 'jj-commits',
            path: `${WORKSPACE_ROOT}/dir/selectedFile`,
            query: 'commitId=selectedCommit&opId=opHead&showParents',
          }),
          vscode.Uri.from({
            scheme: 'jj-commits',
            path: `${WORKSPACE_ROOT}/dir/selectedFile`,
            query: 'commitId=selectedCommit&opId=opHead',
          }),
        ],
      ],
    );
  });

  it('resolves changes resource group from fresh repoState when ResourceStates are stale', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeParentInWorkingCopyDiffs', false);
    const staleWcCommit = fakeCommit({
      id: new CommitId('staleWcCommit'),
      active: true,
      files: [makeCommitFile('dir/wcCommit')],
    });
    const changesGroup = createResourceGroup(
      'changes',
      'Changes in Working Copy',
      [new ResourceState(staleWcCommit.files[0], staleWcCommit)],
    );

    await expectAsync(
      run(api, getSelectedCommit, [changesGroup]),
    ).toBeResolved();

    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.changes',
      'Working Copy',
      [
        [
          emptyUri,
          vscode.Uri.from({
            scheme: 'jj-working-copy-parent',
            path: `${WORKSPACE_ROOT}/dir/wcCommit`,
          }),
          vscode.Uri.file(`${WORKSPACE_ROOT}/dir/wcCommit`),
        ],
      ],
    );
  });

  it('resolves parent resource group from fresh repoState when ResourceStates are stale', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeWorkingCopyInParentDiffs', false);
    const staleParentCommit = fakeCommit({
      id: new CommitId('staleParentCommit'),
      isWorkingCopyParentCommit: true,
      files: [makeCommitFile('dir/wcParent')],
    });
    const parentGroup = createResourceGroup('parent', 'Changes in Parent', [
      new ResourceState(staleParentCommit.files[0], staleParentCommit),
    ]);

    await expectAsync(
      run(api, getSelectedCommit, [parentGroup]),
    ).toBeResolved();

    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.changes',
      'wcParentDisplayId',
      [
        [
          emptyUri,
          vscode.Uri.from({
            scheme: 'jj-commits',
            path: `${WORKSPACE_ROOT}/dir/wcParent`,
            query: 'commitId=wcParent&opId=opHead&showParents',
          }),
          vscode.Uri.from({
            scheme: 'jj-commits',
            path: `${WORKSPACE_ROOT}/dir/wcParent`,
            query: 'commitId=wcParent&opId=opHead',
          }),
        ],
      ],
    );
  });

  it('evolves selected commit when its commit id changed before getRepoState', async () => {
    const staleSelected = fakeCommit({
      id: new CommitId('staleSelectedCommit'),
      changeId: new ChangeId('selectedChangeId'),
      displayId: 'selectedDisplayId',
      parentIds: [baseCommit.id],
      files: [makeCommitFile('dir/selectedFile')],
    });
    const evolvedSelected = fakeCommit({
      id: new CommitId('evolvedSelectedCommit'),
      changeId: new ChangeId('selectedChangeId'),
      displayId: 'selectedDisplayId',
      parentIds: [baseCommit.id],
      files: [makeCommitFile('dir/selectedFile')],
    });
    repoState.commits.push(evolvedSelected);
    selectedCommit = staleSelected;
    const resourceGroup = createResourceGroup(
      'selected',
      'Changes in selectedDisplayId',
      [new ResourceState(staleSelected.files[0], staleSelected)],
    );

    await expectAsync(
      run(api, getSelectedCommit, [resourceGroup]),
    ).toBeResolved();

    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.changes',
      'selectedDisplayId',
      [
        [
          emptyUri,
          vscode.Uri.from({
            scheme: 'jj-commits',
            path: `${WORKSPACE_ROOT}/dir/selectedFile`,
            query: 'commitId=evolvedSelectedCommit&opId=opHead&showParents',
          }),
          vscode.Uri.from({
            scheme: 'jj-commits',
            path: `${WORKSPACE_ROOT}/dir/selectedFile`,
            query: 'commitId=evolvedSelectedCommit&opId=opHead',
          }),
        ],
      ],
    );
  });

  it('opens diffs for empty changes, parent, and selected resource groups', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeParentInWorkingCopyDiffs', false);
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeWorkingCopyInParentDiffs', false);
    wcCommit.files = [];
    wcParent.files = [];
    const emptySelected = fakeCommit({
      id: new CommitId('selectedCommit'),
      displayId: 'selectedDisplayId',
      parentIds: [baseCommit.id],
      files: [],
    });
    repoState.commits.push(emptySelected);
    selectedCommit = emptySelected;

    await run(api, getSelectedCommit, [
      createResourceGroup('changes', 'Changes in Working Copy'),
    ]);
    await run(api, getSelectedCommit, [
      createResourceGroup('parent', 'Changes in Parent'),
    ]);
    await run(api, getSelectedCommit, [
      createResourceGroup('selected', 'Changes in selectedDisplayId'),
    ]);

    expect(executeCommandSpy).toHaveBeenCalledWith(
      'vscode.changes',
      'Working Copy',
      [],
    );
    expect(executeCommandSpy).toHaveBeenCalledWith(
      'vscode.changes',
      'wcParentDisplayId',
      [],
    );
    expect(executeCommandSpy).toHaveBeenCalledWith(
      'vscode.changes',
      'selectedDisplayId',
      [],
    );
  });

  it('rejects parent resource group when no or multiple working copy parents exist', async () => {
    wcParent.isWorkingCopyParentCommit = false;
    const parentGroup = createResourceGroup('parent', 'Changes in Parent');
    await expectAsync(
      run(api, getSelectedCommit, [parentGroup]),
    ).toBeRejectedWithError('No working copy parent commit to diff');

    wcParent.isWorkingCopyParentCommit = true;
    repoState.commits.push(
      fakeCommit({
        id: new CommitId('secondParent'),
        isWorkingCopyParentCommit: true,
      }),
    );
    await expectAsync(
      run(api, getSelectedCommit, [parentGroup]),
    ).toBeRejectedWithError('No working copy parent commit to diff');
  });

  it('rejects selected resource group when no commit is selected or it no longer exists', async () => {
    const selectedGroup = createResourceGroup(
      'selected',
      'Changes in Selected Commit',
    );
    await expectAsync(
      run(api, getSelectedCommit, [selectedGroup]),
    ).toBeRejectedWithError('No selected commit to diff');

    selectedCommit = fakeCommit({
      id: new CommitId('abandoned'),
      changeId: new ChangeId('abandonedChange'),
    });
    await expectAsync(
      run(api, getSelectedCommit, [selectedGroup]),
    ).toBeRejectedWithError('No selected commit to diff');
  });

  it('rejects unexpected resource group ids', async () => {
    await expectAsync(
      run(api, getSelectedCommit, [
        createResourceGroup('unknown', 'Unknown Group'),
      ]),
    ).toBeRejectedWithError('Unexpected resource group id: unknown');

    await expectAsync(
      run(api, getSelectedCommit, [
        createResourceGroup('conflicts', 'Conflicts in Working Copy', [
          new ResourceState(wcCommit.files[0], wcCommit),
        ]),
      ]),
    ).toBeRejectedWithError('Unexpected resource group id: conflicts');
  });
});
