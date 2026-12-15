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
  Bookmark,
  Commit,
  CommitFile,
  CommitId,
  FileId,
  ModificationType,
  OperationId,
  RepoState,
} from '../../api/api';
import {fakeCommit} from '../../testing/fakes';
import {fakeVscode, installVscode} from '../../testing/install_vscode';
import {Merge} from '../../utils/merge';
import {WorkingCopy} from './working_copy';

const commitFile: CommitFile = {
  path: '/path',
  modificationType: ModificationType.DELETED,
  mergedFileMetadata: Merge.fromResolved(undefined),
};

function makeBookmark(overrides: Partial<Bookmark> = {}): Bookmark {
  return {
    name: 'bookmark',
    needsUpload: false,
    isConflicted: false,
    ...overrides,
  };
}

function makeRepoState(overrides: Partial<RepoState> = {}): RepoState {
  return {
    opHead: new OperationId('opHead'),
    commits: [],
    conflictedFiles: [],
    ...overrides,
  };
}

describe('Working Copy', () => {
  let emitter: vscode.EventEmitter<Commit | undefined>;
  let workingCopy: WorkingCopy;

  const newSourceControl = (): vscode.SourceControl => {
    return jasmine.createSpyObj<vscode.SourceControl>(
      'SourceControl',
      ['createResourceGroup'],
      {
        createResourceGroup: (id: string, label: string) => ({
          resourceStates: [],
          id,
          label,
          dispose: () => {},
        }),
        inputBox: {
          value: '',
          placeholder: '',
          visible: false,
          enabled: false,
        },
      },
    );
  };

  beforeEach(() => {
    installVscode();
    fakeVscode().workspace.workspaceFolders = [
      {uri: vscode.Uri.file('/workspace/root/'), name: 'root', index: 0},
    ];
    const sourceControl = newSourceControl();
    emitter = new vscode.EventEmitter<Commit | undefined>();
    workingCopy = new WorkingCopy(sourceControl, emitter.event);
  });

  afterEach(() => {
    workingCopy.dispose();
    emitter.dispose();
  });

  it('verifies EventEmitter updates selectedGroup state', async () => {
    expect(workingCopy.selectedGroup.resourceStates).toEqual([]);
    emitter.fire(
      fakeCommit({
        displayId: 'displayId',
        files: [commitFile],
      }),
    );
    expect(workingCopy.selectedGroup.resourceStates).toHaveSize(1);
    expect(
      workingCopy.selectedGroup.resourceStates[0].resourceUri.toString(),
    ).toBe(vscode.Uri.file('/workspace/root/path').toString());
    expect(workingCopy.selectedGroup.label).toBe('Changes in displayId');
  });

  it('provideOriginalResource returns working copy parent if config is false', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeParentInWorkingCopyDiffs', false);

    const wcCommit = fakeCommit({
      id: new CommitId('wcCommit'),
      parentIds: [new CommitId('wcParent')],
      active: true,
    });
    const wcParentCommit = fakeCommit({
      id: new CommitId('wcParent'),
      parentIds: [new CommitId('p4base')],
      isWorkingCopyParentCommit: true,
    });
    const commits = [wcCommit, wcParentCommit];
    await workingCopy.update(makeRepoState({commits}));
    expect(
      workingCopy
        .provideOriginalResource(
          vscode.Uri.file('/google/src/cloud/user/ws/google3/path'),
        )
        ?.toString(),
    ).toBe(
      vscode.Uri.from({
        scheme: 'jj-working-copy-parent',
        path: '/google/src/cloud/user/ws/google3/path',
      }).toString(),
    );
  });

  it('provideOriginalResource returns working copy parents if config is true', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeParentInWorkingCopyDiffs', true);
    const wcCommit = fakeCommit({
      id: new CommitId('wcCommit'),
      parentIds: [new CommitId('wcParent')],
      active: true,
    });
    const wcParentCommit = fakeCommit({
      id: new CommitId('wcParent'),
      parentIds: [new CommitId('p4base')],
      isWorkingCopyParentCommit: true,
    });
    const commits = [wcCommit, wcParentCommit];
    await workingCopy.update(
      makeRepoState({commits, opHead: new OperationId('opHead')}),
    );
    expect(
      workingCopy
        .provideOriginalResource(
          vscode.Uri.file('/google/src/cloud/user/ws/google3/path'),
        )
        ?.toString(),
    ).toBe(
      vscode.Uri.from({
        scheme: 'jj-commits',
        path: '/google/src/cloud/user/ws/google3/path',
        query: 'commitId=wcParent&opId=opHead&showParents',
      }).toString(),
    );
  });

  it('correctly updates the conflicts group', async () => {
    const wcCommit = fakeCommit({
      id: new CommitId('wcCommit'),
      parentIds: [new CommitId('wcParent')],
      active: true,
    });
    const conflictedFile: CommitFile = {
      path: 'google3/file_with_conflict',
      modificationType: ModificationType.CONFLICTED,
      mergedFileMetadata: Merge.fromAlternatingAddsAndRemoves([
        {
          fileId: new FileId('psha2-1'),
        },
        {
          fileId: new FileId('psha2-2'),
        },
        {
          fileId: new FileId('psha2-3'),
        },
      ]),
    };

    await workingCopy.update(
      makeRepoState({
        commits: [wcCommit],
        conflictedFiles: [conflictedFile],
      }),
    );
    expect(workingCopy.conflictsGroup.hideWhenEmpty).toBeTrue();
    expect(workingCopy.conflictsGroup.resourceStates).toHaveSize(1);
    expect(
      workingCopy.conflictsGroup.resourceStates[0].resourceUri.toString(),
    ).toBe(
      vscode.Uri.file('/workspace/root/google3/file_with_conflict').toString(),
    );
  });

  describe('shows correct label for selected commit', () => {
    it('shows bookmarks and change id', async () => {
      await vscode.workspace
        .getConfiguration('jj')
        .update('graph.showChangeId', true);
      emitter.fire(
        fakeCommit({
          displayId: 'displayId',
          bookmarks: [makeBookmark({name: 'cl/123'})],
          files: [commitFile],
        }),
      );
      expect(workingCopy.selectedGroup.label).toBe(
        'Changes in displayId (cl/123)',
      );
    });

    it('shows bookmarks only', async () => {
      await vscode.workspace
        .getConfiguration('jj')
        .update('graph.showChangeId', false);
      emitter.fire(
        fakeCommit({
          displayId: 'displayId',
          bookmarks: [makeBookmark({name: 'cl/123'})],
          files: [commitFile],
        }),
      );
      expect(workingCopy.selectedGroup.label).toBe(
        'Changes in Selected Commit (cl/123)',
      );
    });

    it('shows change id only', async () => {
      await vscode.workspace
        .getConfiguration('jj')
        .update('graph.showChangeId', true);
      emitter.fire(
        fakeCommit({
          displayId: 'displayId',
          files: [commitFile],
        }),
      );
      expect(workingCopy.selectedGroup.label).toBe('Changes in displayId');
    });

    it('shows none', async () => {
      await vscode.workspace
        .getConfiguration('jj')
        .update('graph.showChangeId', false);
      emitter.fire(
        fakeCommit({
          displayId: 'displayId',
          files: [commitFile],
        }),
      );
      expect(workingCopy.selectedGroup.label).toBe(
        'Changes in Selected Commit',
      );
    });
  });

  describe('updates parentGroup correctly', () => {
    it('shows parentGroup when parent is pending', async () => {
      const parentCommit = fakeCommit({
        id: new CommitId('parentCommit'),
        files: [commitFile],
        isWorkingCopyParentCommit: true,
      });
      const wcCommit = fakeCommit({
        id: new CommitId('wcCommit'),
        parentIds: [parentCommit.id],
        active: true,
      });
      await workingCopy.update(
        makeRepoState({commits: [wcCommit, parentCommit]}),
      );
      expect(workingCopy.parentGroup.hideWhenEmpty).toBeFalse();
      expect(workingCopy.parentGroup.resourceStates).toHaveSize(1);
    });

    it('hides parentGroup when parent is immutable', async () => {
      const parentCommit = fakeCommit({
        id: new CommitId('parentCommit'),
        isImmutable: true,
        files: [commitFile],
        isWorkingCopyParentCommit: true,
      });
      const wcCommit = fakeCommit({
        id: new CommitId('wcCommit'),
        parentIds: [parentCommit.id],
        active: true,
      });
      await workingCopy.update(
        makeRepoState({commits: [wcCommit, parentCommit]}),
      );
      expect(workingCopy.parentGroup.hideWhenEmpty).toBeTrue();
      expect(workingCopy.parentGroup.resourceStates).toHaveSize(0);
    });
  });

  describe('updates changesGroup label', () => {
    it('shows working copy displayId by default', async () => {
      const wcCommit = fakeCommit({
        id: new CommitId('wcCommit'),
        displayId: 'vlvo',
        active: true,
      });

      await workingCopy.update(makeRepoState({commits: [wcCommit]}));

      expect(workingCopy.changesGroup.label).toBe(
        'Changes in Working Copy (vlvo)',
      );
    });

    it('shows diverged working copy displayId verbatim', async () => {
      const wcCommit = fakeCommit({
        id: new CommitId('wcCommit'),
        displayId: 'vlvo/0',
        active: true,
      });

      await workingCopy.update(makeRepoState({commits: [wcCommit]}));

      expect(workingCopy.changesGroup.label).toBe(
        'Changes in Working Copy (vlvo/0)',
      );
    });

    it('omits working copy displayId when showChangeId is false', async () => {
      await vscode.workspace
        .getConfiguration('jj')
        .update('graph.showChangeId', false);
      const wcCommit = fakeCommit({
        id: new CommitId('wcCommit'),
        displayId: 'vlvo',
        active: true,
      });

      await workingCopy.update(makeRepoState({commits: [wcCommit]}));

      expect(workingCopy.changesGroup.label).toBe('Changes in Working Copy');
    });

    it('omits working copy displayId when displayId is empty', async () => {
      const wcCommit = fakeCommit({
        id: new CommitId('wcCommit'),
        displayId: '',
        active: true,
      });

      await workingCopy.update(makeRepoState({commits: [wcCommit]}));

      expect(workingCopy.changesGroup.label).toBe('Changes in Working Copy');
    });

    it('updates label when working copy commit changes on subsequent update', async () => {
      const firstWc = fakeCommit({
        id: new CommitId('wc1'),
        displayId: 'vlvo',
        active: true,
      });
      await workingCopy.update(makeRepoState({commits: [firstWc]}));
      const nextWc = fakeCommit({
        id: new CommitId('wc2'),
        displayId: 'kxyz',
        active: true,
      });

      await workingCopy.update(makeRepoState({commits: [nextWc]}));

      expect(workingCopy.changesGroup.label).toBe(
        'Changes in Working Copy (kxyz)',
      );
    });
  });

  describe('updates parentGroup label', () => {
    it('shows parent displayId for a single mutable parent by default', async () => {
      const parentCommit = fakeCommit({
        id: new CommitId('parentCommit'),
        displayId: 'tmmp',
        isWorkingCopyParentCommit: true,
      });
      const wcCommit = fakeCommit({
        id: new CommitId('wcCommit'),
        displayId: 'vlvo',
        parentIds: [parentCommit.id],
        active: true,
      });

      await workingCopy.update(
        makeRepoState({commits: [wcCommit, parentCommit]}),
      );

      expect(workingCopy.parentGroup.label).toBe('Changes in Parent (tmmp)');
    });

    it('omits parent displayId when showChangeId is false', async () => {
      await vscode.workspace
        .getConfiguration('jj')
        .update('graph.showChangeId', false);
      const parentCommit = fakeCommit({
        id: new CommitId('parentCommit'),
        displayId: 'tmmp',
        isWorkingCopyParentCommit: true,
      });
      const wcCommit = fakeCommit({
        id: new CommitId('wcCommit'),
        displayId: 'vlvo',
        parentIds: [parentCommit.id],
        active: true,
      });

      await workingCopy.update(
        makeRepoState({commits: [wcCommit, parentCommit]}),
      );

      expect(workingCopy.parentGroup.label).toBe('Changes in Parent');
    });

    it('omits parent displayId when displayId is empty', async () => {
      const parentCommit = fakeCommit({
        id: new CommitId('parentCommit'),
        displayId: '',
        isWorkingCopyParentCommit: true,
      });
      const wcCommit = fakeCommit({
        id: new CommitId('wcCommit'),
        displayId: 'vlvo',
        parentIds: [parentCommit.id],
        active: true,
      });

      await workingCopy.update(
        makeRepoState({commits: [wcCommit, parentCommit]}),
      );

      expect(workingCopy.parentGroup.label).toBe('Changes in Parent');
    });

    it('resets label and hides group when parent is immutable', async () => {
      const mutableParent = fakeCommit({
        id: new CommitId('mutableParent'),
        displayId: 'tmmp',
        isWorkingCopyParentCommit: true,
      });
      const initialWc = fakeCommit({
        id: new CommitId('wc1'),
        displayId: 'vlvo',
        parentIds: [mutableParent.id],
        active: true,
      });
      await workingCopy.update(
        makeRepoState({commits: [initialWc, mutableParent]}),
      );
      const immutableParent = fakeCommit({
        id: new CommitId('immutableParent'),
        displayId: 'zzzz',
        isImmutable: true,
        isWorkingCopyParentCommit: true,
      });
      const nextWc = fakeCommit({
        id: new CommitId('wc2'),
        displayId: 'vlvo',
        parentIds: [immutableParent.id],
        active: true,
      });

      await workingCopy.update(
        makeRepoState({commits: [nextWc, immutableParent]}),
      );

      expect(workingCopy.parentGroup.hideWhenEmpty).toBeTrue();
      expect(workingCopy.parentGroup.label).toBe('Changes in Parent');
    });

    it('resets label and hides group when working copy is a merge commit', async () => {
      const initialParent = fakeCommit({
        id: new CommitId('parent1'),
        displayId: 'tmmp',
        isWorkingCopyParentCommit: true,
      });
      const initialWc = fakeCommit({
        id: new CommitId('wc1'),
        displayId: 'vlvo',
        parentIds: [initialParent.id],
        active: true,
      });
      await workingCopy.update(
        makeRepoState({commits: [initialWc, initialParent]}),
      );
      const secondParent = fakeCommit({
        id: new CommitId('parent2'),
        displayId: 'qrst',
        isWorkingCopyParentCommit: true,
      });
      const mergeWc = fakeCommit({
        id: new CommitId('wcMerge'),
        displayId: 'vlvo',
        parentIds: [initialParent.id, secondParent.id],
        active: true,
      });

      await workingCopy.update(
        makeRepoState({commits: [mergeWc, initialParent, secondParent]}),
      );

      expect(workingCopy.parentGroup.hideWhenEmpty).toBeTrue();
      expect(workingCopy.parentGroup.label).toBe('Changes in Parent');
    });

    it('resets label and hides group when working copy has no parents', async () => {
      const initialParent = fakeCommit({
        id: new CommitId('parent1'),
        displayId: 'tmmp',
        isWorkingCopyParentCommit: true,
      });
      const initialWc = fakeCommit({
        id: new CommitId('wc1'),
        displayId: 'vlvo',
        parentIds: [initialParent.id],
        active: true,
      });
      await workingCopy.update(
        makeRepoState({commits: [initialWc, initialParent]}),
      );
      const rootWc = fakeCommit({
        id: new CommitId('wcRoot'),
        displayId: 'vlvo',
        parentIds: [],
        active: true,
      });

      await workingCopy.update(makeRepoState({commits: [rootWc]}));

      expect(workingCopy.parentGroup.hideWhenEmpty).toBeTrue();
      expect(workingCopy.parentGroup.label).toBe('Changes in Parent');
    });
  });

  describe('updates group labels on configuration change', () => {
    it('removes change IDs immediately when showChangeId becomes false', async () => {
      const parentCommit = fakeCommit({
        id: new CommitId('parentCommit'),
        displayId: 'tmmp',
        isWorkingCopyParentCommit: true,
      });
      const wcCommit = fakeCommit({
        id: new CommitId('wcCommit'),
        displayId: 'vlvo',
        parentIds: [parentCommit.id],
        active: true,
      });
      await workingCopy.update(
        makeRepoState({commits: [wcCommit, parentCommit]}),
      );
      await vscode.workspace
        .getConfiguration('jj')
        .update('graph.showChangeId', false);

      fakeVscode().workspace.onDidChangeConfigurationEmitter.fire({
        affectsConfiguration: (section: string) =>
          section === 'jj.graph.showChangeId',
      });

      expect(workingCopy.changesGroup.label).toBe('Changes in Working Copy');
      expect(workingCopy.parentGroup.label).toBe('Changes in Parent');
    });

    it('adds change IDs immediately when showChangeId becomes true', async () => {
      await vscode.workspace
        .getConfiguration('jj')
        .update('graph.showChangeId', false);
      const parentCommit = fakeCommit({
        id: new CommitId('parentCommit'),
        displayId: 'tmmp',
        isWorkingCopyParentCommit: true,
      });
      const wcCommit = fakeCommit({
        id: new CommitId('wcCommit'),
        displayId: 'vlvo',
        parentIds: [parentCommit.id],
        active: true,
      });
      await workingCopy.update(
        makeRepoState({commits: [wcCommit, parentCommit]}),
      );
      await vscode.workspace
        .getConfiguration('jj')
        .update('graph.showChangeId', true);

      fakeVscode().workspace.onDidChangeConfigurationEmitter.fire({
        affectsConfiguration: (section: string) =>
          section === 'jj.graph.showChangeId',
      });

      expect(workingCopy.changesGroup.label).toBe(
        'Changes in Working Copy (vlvo)',
      );
      expect(workingCopy.parentGroup.label).toBe('Changes in Parent (tmmp)');
    });

    it('keeps default labels without throwing before initial update', async () => {
      await vscode.workspace
        .getConfiguration('jj')
        .update('graph.showChangeId', false);

      fakeVscode().workspace.onDidChangeConfigurationEmitter.fire({
        affectsConfiguration: (section: string) =>
          section === 'jj.graph.showChangeId',
      });

      expect(workingCopy.changesGroup.label).toBe('Changes in Working Copy');
      expect(workingCopy.parentGroup.label).toBe('Changes in Parent');
    });
  });
});
