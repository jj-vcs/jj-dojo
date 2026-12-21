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
import {diffCommitOrWorkingCopy, diffWorkingCopy} from './open_diff';

const WORKSPACE_ROOT = '/workspace/root';

function makeUri(relPath: string): vscode.Uri {
  const normalized = relPath.startsWith('/') ? relPath.slice(1) : relPath;
  return vscode.Uri.file(`${WORKSPACE_ROOT}/${normalized}`);
}

function makeCommitFile(
  path: string,
  modificationType = ModificationType.MODIFIED,
  source?: string,
): CommitFile {
  return {
    path,
    modificationType,
    mergedFileMetadata: Merge.fromResolved(undefined),
    ...(source !== undefined ? {source} : {}),
  };
}

describe('open_diff', () => {
  let logger: jasmine.SpyObj<Logger>;
  let executeCommandSpy: jasmine.Spy;
  let wcCommit: MutableCommit;
  let wcParent: MutableCommit;
  let baseCommit: MutableCommit;
  let repoState: {
    opHead: OperationId;
    commits: MutableCommit[];
    conflictedFiles: CommitFile[];
  };
  let api: jasmine.SpyObj<Api>;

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

    vscode.commands.registerCommand('vscode.diff', () => {});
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
    });
    wcCommit = fakeCommit({
      id: new CommitId('wcCommit'),
      parentIds: [wcParent.id],
      active: true,
      displayId: 'wcDisplayId',
    });
    repoState = {
      opHead: new OperationId('opHead'),
      commits: [wcCommit, wcParent, baseCommit],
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

  function markFilesAsDeleted(deletedUris: readonly vscode.Uri[]) {
    const deletedPaths = new Set(deletedUris.map((uri) => uri.path));
    spyOn(vscode.workspace.fs, 'stat').and.callFake(async (inputUri) => {
      if (deletedPaths.has(inputUri.path)) {
        throw vscode.FileSystemError.FileNotFound(inputUri);
      }
      return {
        type: vscode.FileType.File,
        ctime: 0,
        mtime: 0,
        size: 0,
      };
    });
  }

  it('includes parent in working copy diff when includeParentInWorkingCopyDiffs is true', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeParentInWorkingCopyDiffs', true);
    const uri = makeUri('dir/path');
    await expectAsync(diffWorkingCopy(api, [uri])).toBeResolved();
    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.diff',
      vscode.Uri.from({
        scheme: 'jj-commits',
        path: uri.path,
        query: 'commitId=wcParent&opId=opHead&showParents',
      }),
      uri,
      'path (Working Copy)',
      {preview: true},
    );
  });

  it('excludes parent in working copy diff when includeParentInWorkingCopyDiffs is false', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeParentInWorkingCopyDiffs', false);
    const uri = makeUri('dir/path');
    await expectAsync(diffWorkingCopy(api, [uri])).toBeResolved();
    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.diff',
      vscode.Uri.from({
        scheme: 'jj-working-copy-parent',
        path: uri.path,
      }),
      uri,
      'path (Working Copy)',
      {preview: true},
    );
  });

  it('includes parent when includeParentInWorkingCopyDiffs is auto and working copy is empty', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeParentInWorkingCopyDiffs', 'auto');
    wcCommit.files = [];
    const uri = makeUri('dir/path');
    await expectAsync(diffWorkingCopy(api, [uri])).toBeResolved();
    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.diff',
      vscode.Uri.from({
        scheme: 'jj-commits',
        path: uri.path,
        query: 'commitId=wcParent&opId=opHead&showParents',
      }),
      uri,
      'path (Working Copy)',
      {preview: true},
    );
  });

  it('excludes parent when includeParentInWorkingCopyDiffs is auto and working copy has changes', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeParentInWorkingCopyDiffs', 'auto');
    wcCommit.files = [makeCommitFile('dir/path', ModificationType.MODIFIED)];
    const uri = makeUri('dir/path');
    await expectAsync(diffWorkingCopy(api, [uri])).toBeResolved();
    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.diff',
      vscode.Uri.from({
        scheme: 'jj-working-copy-parent',
        path: uri.path,
      }),
      uri,
      'path (Working Copy)',
      {preview: true},
    );
  });

  it('falls back to working copy parent diff when working copy has multiple parents', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeParentInWorkingCopyDiffs', true);
    const secondParent = fakeCommit({
      id: new CommitId('wcParent2'),
      parentIds: [baseCommit.id],
      isWorkingCopyParentCommit: true,
    });
    repoState.commits.push(secondParent);
    wcCommit.parentIds = [wcParent.id, secondParent.id];

    const uri = makeUri('dir/path');
    await expectAsync(diffWorkingCopy(api, [uri])).toBeResolved();
    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.diff',
      vscode.Uri.from({
        scheme: 'jj-working-copy-parent',
        path: uri.path,
      }),
      uri,
      'path (Working Copy)',
      {preview: true},
    );
  });

  it('falls back to working copy parent diff when working copy parent is root', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeParentInWorkingCopyDiffs', true);
    wcParent.parentIds = [];

    const uri = makeUri('dir/path');
    await expectAsync(diffWorkingCopy(api, [uri])).toBeResolved();
    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.diff',
      vscode.Uri.from({
        scheme: 'jj-working-copy-parent',
        path: uri.path,
      }),
      uri,
      'path (Working Copy)',
      {preview: true},
    );
  });

  it('falls back to working copy parent diff when working copy parent is absent from commits', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeParentInWorkingCopyDiffs', true);
    repoState.commits = [wcCommit];

    const uri = makeUri('dir/path');
    await expectAsync(diffWorkingCopy(api, [uri])).toBeResolved();
    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.diff',
      vscode.Uri.from({
        scheme: 'jj-working-copy-parent',
        path: uri.path,
      }),
      uri,
      'path (Working Copy)',
      {preview: true},
    );
  });

  it('includes working copy in parent diff when includeWorkingCopyInParentDiffs is true', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeWorkingCopyInParentDiffs', true);
    const uri = makeUri('dir/path');
    const resourceState = new ResourceState(
      makeCommitFile('dir/path', ModificationType.ADDED),
      fakeCommit({
        id: new CommitId('wcParent'),
        parentIds: [baseCommit.id],
        isWorkingCopyParentCommit: true,
        displayId: 'abcd',
      }),
    );
    await expectAsync(
      diffCommitOrWorkingCopy(api, [resourceState]),
    ).toBeResolved();
    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.diff',
      vscode.Uri.from({
        scheme: 'jj-commits',
        path: uri.path,
        query: 'commitId=wcParent&opId=opHead&showParents',
      }),
      uri,
      'path (abcd ↔ Working Copy)',
      {preview: true},
    );
  });

  it('excludes working copy in parent diff when includeWorkingCopyInParentDiffs is false', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeWorkingCopyInParentDiffs', false);
    const uri = makeUri('dir/path');
    const resourceState = new ResourceState(
      makeCommitFile('dir/path', ModificationType.ADDED),
      fakeCommit({
        id: new CommitId('wcParent'),
        parentIds: [baseCommit.id],
        isWorkingCopyParentCommit: true,
        displayId: 'abcd',
      }),
    );
    await expectAsync(
      diffCommitOrWorkingCopy(api, [resourceState]),
    ).toBeResolved();
    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.diff',
      vscode.Uri.from({
        scheme: 'jj-commits',
        path: uri.path,
        query: 'commitId=wcParent&opId=opHead&showParents',
      }),
      vscode.Uri.from({
        scheme: 'jj-commits',
        path: uri.path,
        query: 'commitId=wcParent&opId=opHead',
      }),
      'path (abcd)',
      {preview: true},
    );
  });

  it('diffs deleted file in working copy against empty file system', async () => {
    const uri = makeUri('dir/no_such_file.txt');
    markFilesAsDeleted([uri]);
    await expectAsync(diffWorkingCopy(api, [uri])).toBeResolved();
    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.diff',
      vscode.Uri.from({
        scheme: 'jj-working-copy-parent',
        path: uri.path,
      }),
      vscode.Uri.from({
        scheme: 'jj-empty-file-system',
        path: uri.path,
      }),
      'no_such_file.txt (Deleted in Working Copy)',
      {preview: true},
    );
  });

  it('diffs deleted file in working copy parent against empty file system', async () => {
    const uri = makeUri('dir/no_such_file.txt');
    const resourceState = new ResourceState(
      makeCommitFile('dir/no_such_file.txt', ModificationType.DELETED),
      wcParent,
    );
    markFilesAsDeleted([uri]);
    await expectAsync(
      diffCommitOrWorkingCopy(api, [resourceState]),
    ).toBeResolved();
    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.diff',
      vscode.Uri.from({
        scheme: 'jj-commits',
        path: uri.path,
        query: 'commitId=wcParent&opId=opHead&showParents',
      }),
      vscode.Uri.from({
        scheme: 'jj-empty-file-system',
        path: uri.path,
      }),
      'no_such_file.txt (Deleted in wcParentDisplayId ↔ Working Copy)',
      {preview: true},
    );
  });

  describe('renamed/copied source path', () => {
    beforeEach(() => {
      wcCommit.files = [
        makeCommitFile('dir/C', ModificationType.RENAMED, 'dir/B'),
      ];
      wcParent.files = [
        makeCommitFile('dir/B', ModificationType.RENAMED, 'dir/A'),
      ];
    });

    it('chains source across parent when includeParentInWorkingCopyDiffs is true', async () => {
      await vscode.workspace
        .getConfiguration('jj')
        .update('includeParentInWorkingCopyDiffs', true);
      const uri = makeUri('dir/C');
      await expectAsync(diffWorkingCopy(api, [uri])).toBeResolved();
      expect(executeCommandSpy).toHaveBeenCalledOnceWith(
        'vscode.diff',
        vscode.Uri.from({
          scheme: 'jj-commits',
          path: makeUri('dir/A').path,
          query: 'commitId=wcParent&opId=opHead&showParents',
        }),
        uri,
        'C (Branched from A)',
        {preview: true},
      );
    });

    it('uses working copy source when includeParentInWorkingCopyDiffs is false', async () => {
      await vscode.workspace
        .getConfiguration('jj')
        .update('includeParentInWorkingCopyDiffs', false);
      const uri = makeUri('dir/C');
      await expectAsync(diffWorkingCopy(api, [uri])).toBeResolved();
      expect(executeCommandSpy).toHaveBeenCalledOnceWith(
        'vscode.diff',
        vscode.Uri.from({
          scheme: 'jj-working-copy-parent',
          path: makeUri('dir/B').path,
        }),
        uri,
        'C (Branched from B)',
        {preview: true},
      );
    });

    it('uses parent source when includeWorkingCopyInParentDiffs is false', async () => {
      await vscode.workspace
        .getConfiguration('jj')
        .update('includeWorkingCopyInParentDiffs', false);
      const resourceState = new ResourceState(
        makeCommitFile('dir/B', ModificationType.RENAMED, 'dir/A'),
        wcParent,
      );
      await expectAsync(
        diffCommitOrWorkingCopy(api, [resourceState]),
      ).toBeResolved();
      expect(executeCommandSpy).toHaveBeenCalledOnceWith(
        'vscode.diff',
        vscode.Uri.from({
          scheme: 'jj-commits',
          path: makeUri('dir/A').path,
          query: 'commitId=wcParent&opId=opHead&showParents',
        }),
        vscode.Uri.from({
          scheme: 'jj-commits',
          path: makeUri('dir/B').path,
          query: 'commitId=wcParent&opId=opHead',
        }),
        'B (Branched from A)',
        {preview: true},
      );
    });
  });

  describe('diffCommitOrWorkingCopy multi-file', () => {
    let emptyUri: vscode.Uri;

    beforeEach(() => {
      emptyUri = vscode.Uri.from({
        scheme: 'jj-empty-file-system',
      });
    });

    it('opens vscode.changes sorted by path for multiple working copy files', async () => {
      await vscode.workspace
        .getConfiguration('jj')
        .update('includeParentInWorkingCopyDiffs', false);
      const stateZ = new ResourceState(
        makeCommitFile('dir/z.ts', ModificationType.MODIFIED),
        wcCommit,
      );
      const stateA = new ResourceState(
        makeCommitFile('dir/a.ts', ModificationType.MODIFIED),
        wcCommit,
      );

      await expectAsync(
        diffCommitOrWorkingCopy(api, [stateZ, stateA]),
      ).toBeResolved();

      const uriA = makeUri('dir/a.ts');
      const uriZ = makeUri('dir/z.ts');
      expect(executeCommandSpy).toHaveBeenCalledOnceWith(
        'vscode.changes',
        'Working Copy',
        [
          [
            emptyUri,
            vscode.Uri.from({
              scheme: 'jj-working-copy-parent',
              path: uriA.path,
            }),
            uriA,
          ],
          [
            emptyUri,
            vscode.Uri.from({
              scheme: 'jj-working-copy-parent',
              path: uriZ.path,
            }),
            uriZ,
          ],
        ],
      );
    });

    it('opens vscode.changes with parent included when includeParentInWorkingCopyDiffs is true', async () => {
      await vscode.workspace
        .getConfiguration('jj')
        .update('includeParentInWorkingCopyDiffs', true);
      const stateA = new ResourceState(
        makeCommitFile('dir/a.ts', ModificationType.MODIFIED),
        wcCommit,
      );
      const stateB = new ResourceState(
        makeCommitFile('dir/b.ts', ModificationType.MODIFIED),
        wcCommit,
      );

      await expectAsync(
        diffCommitOrWorkingCopy(api, [stateA, stateB]),
      ).toBeResolved();

      const uriA = makeUri('dir/a.ts');
      const uriB = makeUri('dir/b.ts');
      expect(executeCommandSpy).toHaveBeenCalledOnceWith(
        'vscode.changes',
        'Working Copy',
        [
          [
            emptyUri,
            vscode.Uri.from({
              scheme: 'jj-commits',
              path: uriA.path,
              query: 'commitId=wcParent&opId=opHead&showParents',
            }),
            uriA,
          ],
          [
            emptyUri,
            vscode.Uri.from({
              scheme: 'jj-commits',
              path: uriB.path,
              query: 'commitId=wcParent&opId=opHead&showParents',
            }),
            uriB,
          ],
        ],
      );
    });

    it('handles deleted and renamed files in a multi-file working copy diff', async () => {
      await vscode.workspace
        .getConfiguration('jj')
        .update('includeParentInWorkingCopyDiffs', false);
      const deletedFile = makeCommitFile(
        'dir/deleted.ts',
        ModificationType.DELETED,
      );
      const renamedFile = makeCommitFile(
        'dir/renamed.ts',
        ModificationType.RENAMED,
        'dir/original.ts',
      );
      wcCommit.files = [deletedFile, renamedFile];
      const deletedUri = makeUri('dir/deleted.ts');
      const renamedUri = makeUri('dir/renamed.ts');
      const originalUri = makeUri('dir/original.ts');
      markFilesAsDeleted([deletedUri]);

      await expectAsync(
        diffCommitOrWorkingCopy(api, [
          new ResourceState(renamedFile, wcCommit),
          new ResourceState(deletedFile, wcCommit),
        ]),
      ).toBeResolved();

      expect(executeCommandSpy).toHaveBeenCalledOnceWith(
        'vscode.changes',
        'Working Copy',
        [
          [
            emptyUri,
            vscode.Uri.from({
              scheme: 'jj-working-copy-parent',
              path: deletedUri.path,
            }),
            vscode.Uri.from({
              scheme: 'jj-empty-file-system',
              path: deletedUri.path,
            }),
          ],
          [
            emptyUri,
            vscode.Uri.from({
              scheme: 'jj-working-copy-parent',
              path: originalUri.path,
            }),
            renamedUri,
          ],
        ],
      );
    });

    it('opens vscode.changes for a non-parent commit using displayId', async () => {
      const otherCommit = fakeCommit({
        id: new CommitId('otherCommit'),
        parentIds: [baseCommit.id],
        displayId: 'otherDisplayId',
      });
      const stateA = new ResourceState(
        makeCommitFile('dir/a.ts', ModificationType.MODIFIED),
        otherCommit,
      );
      const stateB = new ResourceState(
        makeCommitFile('dir/b.ts', ModificationType.MODIFIED),
        otherCommit,
      );

      await expectAsync(
        diffCommitOrWorkingCopy(api, [stateA, stateB]),
      ).toBeResolved();

      const uriA = makeUri('dir/a.ts');
      const uriB = makeUri('dir/b.ts');
      expect(executeCommandSpy).toHaveBeenCalledOnceWith(
        'vscode.changes',
        'otherDisplayId',
        [
          [
            emptyUri,
            vscode.Uri.from({
              scheme: 'jj-commits',
              path: uriA.path,
              query: 'commitId=otherCommit&opId=opHead&showParents',
            }),
            vscode.Uri.from({
              scheme: 'jj-commits',
              path: uriA.path,
              query: 'commitId=otherCommit&opId=opHead',
            }),
          ],
          [
            emptyUri,
            vscode.Uri.from({
              scheme: 'jj-commits',
              path: uriB.path,
              query: 'commitId=otherCommit&opId=opHead&showParents',
            }),
            vscode.Uri.from({
              scheme: 'jj-commits',
              path: uriB.path,
              query: 'commitId=otherCommit&opId=opHead',
            }),
          ],
        ],
      );
    });

    it('falls back to commit id hex in multi-diff title when displayId is empty', async () => {
      const otherCommit = fakeCommit({
        id: new CommitId('commitHexId'),
        parentIds: [baseCommit.id],
        displayId: '',
      });
      const stateA = new ResourceState(
        makeCommitFile('dir/a.ts', ModificationType.MODIFIED),
        otherCommit,
      );
      const stateB = new ResourceState(
        makeCommitFile('dir/b.ts', ModificationType.MODIFIED),
        otherCommit,
      );

      await expectAsync(
        diffCommitOrWorkingCopy(api, [stateA, stateB]),
      ).toBeResolved();

      expect(executeCommandSpy).toHaveBeenCalledOnceWith(
        'vscode.changes',
        'commitHexId',
        jasmine.any(Array),
      );
    });

    it('uses Multiple Commits title and sorts by commit id across different commits', async () => {
      await vscode.workspace
        .getConfiguration('jj')
        .update('includeParentInWorkingCopyDiffs', false);
      await vscode.workspace
        .getConfiguration('jj')
        .update('includeWorkingCopyInParentDiffs', false);
      const parentState = new ResourceState(
        makeCommitFile('dir/shared.ts', ModificationType.MODIFIED),
        wcParent,
      );
      const wcState = new ResourceState(
        makeCommitFile('dir/shared.ts', ModificationType.MODIFIED),
        wcCommit,
      );

      await expectAsync(
        diffCommitOrWorkingCopy(api, [parentState, wcState]),
      ).toBeResolved();

      const sharedUri = makeUri('dir/shared.ts');
      expect(executeCommandSpy).toHaveBeenCalledOnceWith(
        'vscode.changes',
        'Multiple Commits',
        [
          [
            emptyUri,
            vscode.Uri.from({
              scheme: 'jj-working-copy-parent',
              path: sharedUri.path,
            }),
            sharedUri,
          ],
          [
            emptyUri,
            vscode.Uri.from({
              scheme: 'jj-commits',
              path: sharedUri.path,
              query: 'commitId=wcParent&opId=opHead&showParents',
            }),
            vscode.Uri.from({
              scheme: 'jj-commits',
              path: sharedUri.path,
              query: 'commitId=wcParent&opId=opHead',
            }),
          ],
        ],
      );
    });

    it('deduplicates repeated ResourceState arguments in multi-file diff', async () => {
      await vscode.workspace
        .getConfiguration('jj')
        .update('includeParentInWorkingCopyDiffs', false);
      const stateA = new ResourceState(
        makeCommitFile('dir/a.ts', ModificationType.MODIFIED),
        wcCommit,
      );
      const stateB = new ResourceState(
        makeCommitFile('dir/b.ts', ModificationType.MODIFIED),
        wcCommit,
      );
      const duplicateStateA = new ResourceState(
        makeCommitFile('dir/a.ts', ModificationType.MODIFIED),
        wcCommit,
      );

      await expectAsync(
        diffCommitOrWorkingCopy(api, [stateB, stateA, duplicateStateA]),
      ).toBeResolved();

      const uriA = makeUri('dir/a.ts');
      const uriB = makeUri('dir/b.ts');
      expect(executeCommandSpy).toHaveBeenCalledOnceWith(
        'vscode.changes',
        'Working Copy',
        [
          [
            emptyUri,
            vscode.Uri.from({
              scheme: 'jj-working-copy-parent',
              path: uriA.path,
            }),
            uriA,
          ],
          [
            emptyUri,
            vscode.Uri.from({
              scheme: 'jj-working-copy-parent',
              path: uriB.path,
            }),
            uriB,
          ],
        ],
      );
    });

    it('opens single-file vscode.diff when duplicate arguments collapse to one unique file', async () => {
      await vscode.workspace
        .getConfiguration('jj')
        .update('includeParentInWorkingCopyDiffs', false);
      const stateA = new ResourceState(
        makeCommitFile('dir/a.ts', ModificationType.MODIFIED),
        wcCommit,
      );
      const duplicateStateA = new ResourceState(
        makeCommitFile('dir/a.ts', ModificationType.MODIFIED),
        wcCommit,
      );

      await expectAsync(
        diffCommitOrWorkingCopy(api, [stateA, duplicateStateA]),
      ).toBeResolved();

      const uriA = makeUri('dir/a.ts');
      expect(executeCommandSpy).toHaveBeenCalledOnceWith(
        'vscode.diff',
        vscode.Uri.from({
          scheme: 'jj-working-copy-parent',
          path: uriA.path,
        }),
        uriA,
        'a.ts (Working Copy)',
        {preview: true},
      );
    });

    it('returns silently when called with empty arguments', async () => {
      await expectAsync(diffCommitOrWorkingCopy(api, [])).toBeResolved();

      expect(api.getRepoState).not.toHaveBeenCalled();
      expect(executeCommandSpy).not.toHaveBeenCalled();
    });

    it('returns silently when any argument is undefined', async () => {
      const stateA = new ResourceState(
        makeCommitFile('dir/a.ts', ModificationType.MODIFIED),
        wcCommit,
      );

      await expectAsync(
        diffCommitOrWorkingCopy(api, [stateA, undefined]),
      ).toBeResolved();

      expect(api.getRepoState).not.toHaveBeenCalled();
      expect(executeCommandSpy).not.toHaveBeenCalled();
    });

    it('rejects when any argument is not a ResourceState', async () => {
      const stateA = new ResourceState(
        makeCommitFile('dir/a.ts', ModificationType.MODIFIED),
        wcCommit,
      );

      await expectAsync(
        diffCommitOrWorkingCopy(api, [stateA, 'not-a-resource-state']),
      ).toBeRejectedWithError(
        /diffCommitOrWorkingCopy args\[1\] must be a ResourceState\./,
      );

      expect(api.getRepoState).not.toHaveBeenCalled();
      expect(executeCommandSpy).not.toHaveBeenCalled();
    });
  });

  describe('diffWorkingCopy validation', () => {
    it('rejects when called without exactly one argument', async () => {
      await expectAsync(diffWorkingCopy(api, [])).toBeRejectedWithError(
        /diffWorkingCopy must be called with exactly one argument\./,
      );
    });

    it('rejects when argument is not a vscode.Uri', async () => {
      await expectAsync(
        diffWorkingCopy(api, ['not-a-uri']),
      ).toBeRejectedWithError(
        /diffWorkingCopy args\[0\] must be a vscode\.Uri\./,
      );
    });
  });
});
