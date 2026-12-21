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
  CommitFile,
  CommitId,
  ModificationType,
  MutableCommit,
  OperationId,
  RepoState,
} from '../../api/api';
import {fakeCommit} from '../../testing/fakes';
import {fakeVscode, installVscode} from '../../testing/install_vscode';
import {Merge} from '../../utils/merge';
import {FileDecorationProvider} from './file_decoration_provider';

const WORKSPACE_ROOT = '/workspace/root';

function makeUri(relPath: string): vscode.Uri {
  return vscode.Uri.file(`${WORKSPACE_ROOT}/${relPath}`);
}

function makeCommitFile(
  path: string,
  modificationType: ModificationType,
): CommitFile {
  return {
    path,
    modificationType,
    mergedFileMetadata: Merge.fromResolved(undefined),
  };
}

describe('FileDecorationProvider', () => {
  let provider: FileDecorationProvider;
  let wcCommit: MutableCommit;
  let wcParent: MutableCommit;
  let repoState: {
    opHead: OperationId;
    commits: MutableCommit[];
    conflictedFiles: CommitFile[];
  };

  beforeEach(() => {
    installVscode();
    fakeVscode().workspace.workspaceFolders = [
      {uri: vscode.Uri.file(WORKSPACE_ROOT), name: 'root', index: 0},
    ];
    provider = new FileDecorationProvider();
    wcParent = fakeCommit({
      id: new CommitId('wcParent'),
      isWorkingCopyParentCommit: true,
    });
    wcCommit = fakeCommit({
      id: new CommitId('wcCommit'),
      parentIds: [wcParent.id],
      active: true,
    });
    repoState = {
      opHead: new OperationId('opHead'),
      commits: [wcCommit, wcParent],
      conflictedFiles: [],
    };
  });

  afterEach(() => {
    provider.dispose();
  });

  it('decorates working copy commit files', () => {
    wcCommit.files = [
      makeCommitFile('added.txt', ModificationType.ADDED),
      makeCommitFile('modified.txt', ModificationType.MODIFIED),
      makeCommitFile('deleted.txt', ModificationType.DELETED),
      makeCommitFile('conflicted.txt', ModificationType.CONFLICTED),
    ];
    provider.update(repoState as RepoState);

    expect(provider.provideFileDecoration(makeUri('added.txt'))).toEqual(
      jasmine.objectContaining({
        badge: 'A',
        color: new vscode.ThemeColor('jjDecoration.added'),
      }),
    );
    expect(provider.provideFileDecoration(makeUri('modified.txt'))).toEqual(
      jasmine.objectContaining({
        badge: 'M',
        color: new vscode.ThemeColor('jjDecoration.modified'),
      }),
    );
    expect(provider.provideFileDecoration(makeUri('deleted.txt'))).toEqual(
      jasmine.objectContaining({
        badge: 'D',
        color: new vscode.ThemeColor('jjDecoration.deleted'),
      }),
    );
    expect(provider.provideFileDecoration(makeUri('conflicted.txt'))).toEqual(
      jasmine.objectContaining({
        badge: 'C',
        color: new vscode.ThemeColor('jjDecoration.conflicted'),
      }),
    );
  });

  it('decorates working copy parent commit files', () => {
    wcParent.files = [
      makeCommitFile('added.txt', ModificationType.ADDED),
      makeCommitFile('modified.txt', ModificationType.MODIFIED),
      makeCommitFile('deleted.txt', ModificationType.DELETED),
      makeCommitFile('conflicted.txt', ModificationType.CONFLICTED),
    ];
    provider.update(repoState as RepoState);

    expect(provider.provideFileDecoration(makeUri('added.txt'))).toEqual(
      jasmine.objectContaining({badge: 'Ⓐ'}),
    );
    expect(provider.provideFileDecoration(makeUri('modified.txt'))).toEqual(
      jasmine.objectContaining({badge: 'Ⓜ'}),
    );
    expect(provider.provideFileDecoration(makeUri('deleted.txt'))).toEqual(
      jasmine.objectContaining({badge: 'Ⓓ'}),
    );
    expect(provider.provideFileDecoration(makeUri('conflicted.txt'))).toEqual(
      jasmine.objectContaining({badge: 'Ⓒ'}),
    );
  });

  it('gives working copy decorations precedence over parent decorations', () => {
    wcCommit.files = [
      makeCommitFile('modified.txt', ModificationType.MODIFIED),
    ];
    wcParent.files = [makeCommitFile('modified.txt', ModificationType.ADDED)];
    provider.update(repoState as RepoState);

    expect(provider.provideFileDecoration(makeUri('modified.txt'))).toEqual(
      jasmine.objectContaining({badge: 'M'}),
    );
  });

  it('omits decorations for immutable working copy parent', () => {
    wcParent.files = [
      makeCommitFile('modified.txt', ModificationType.MODIFIED),
    ];
    wcParent.isImmutable = true;
    provider.update(repoState as RepoState);

    expect(
      provider.provideFileDecoration(makeUri('modified.txt')),
    ).toBeUndefined();
  });

  it('handles parent commit absent from repoState.commits without throwing', () => {
    repoState.commits = [wcCommit];
    wcCommit.files = [makeCommitFile('wc.txt', ModificationType.ADDED)];

    expect(() => provider.update(repoState as RepoState)).not.toThrow();
    expect(provider.provideFileDecoration(makeUri('wc.txt'))).toEqual(
      jasmine.objectContaining({badge: 'A'}),
    );
  });

  it('decorates conflicted files from repoState.conflictedFiles even when not in wcCommit.files', () => {
    repoState.conflictedFiles = [
      makeCommitFile('inherited_conflict.txt', ModificationType.CONFLICTED),
    ];
    provider.update(repoState as RepoState);

    expect(
      provider.provideFileDecoration(makeUri('inherited_conflict.txt')),
    ).toEqual(jasmine.objectContaining({badge: 'C'}));
  });

  it('fires onDidChangeFileDecorations for added and cleared paths', () => {
    const fired: Array<undefined | vscode.Uri | vscode.Uri[]> = [];
    const sub = provider.onDidChangeFileDecorations((uris) => fired.push(uris));

    wcCommit.files = [makeCommitFile('a.txt', ModificationType.MODIFIED)];
    provider.update(repoState as RepoState);

    wcCommit.files = [makeCommitFile('b.txt', ModificationType.ADDED)];
    provider.update(repoState as RepoState);
    sub.dispose();

    const secondUpdate = (fired[1] as vscode.Uri[]).map((u) => u.path).sort();
    expect(secondUpdate).toEqual([
      `${WORKSPACE_ROOT}/a.txt`,
      `${WORKSPACE_ROOT}/b.txt`,
    ]);
  });

  it('ignores non-file URIs', () => {
    wcCommit.files = [makeCommitFile('a.txt', ModificationType.MODIFIED)];
    provider.update(repoState as RepoState);

    expect(
      provider.provideFileDecoration(
        vscode.Uri.from({
          scheme: 'jj-commits',
          path: `${WORKSPACE_ROOT}/a.txt`,
        }),
      ),
    ).toBeUndefined();
  });
});
