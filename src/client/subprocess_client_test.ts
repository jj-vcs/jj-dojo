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

/// <reference types="node" />

import * as fs from 'fs';
import * as path from 'path';
import {FileId, ModificationType} from '../api/api';
import {SubprocessClient} from './subprocess_client';
import {newRepo} from '../testing/new_repo';
import {Merge} from '../utils/merge';
import {TEST_ONLY} from './subprocess_util';

const {setMaxBufferForTest, resetMaxBufferForTest} = TEST_ONLY;

async function getLog(
  jj: (...args: string[]) => Promise<{stdout: string; stderr: string}>,
): Promise<string[]> {
  const {stdout} = await jj(
    '--no-integrate-operation',
    'log',
    '--color=never',
    '-T',
    'separate(" ", if(root, "root()", coalesce(description.first_line(), "(no description)")), bookmarks, working_copies, if(divergent, "(divergent)"), if(conflict, "(conflict)")) ++ "\\n"',
  );
  return stdout.trim().split('\n');
}

describe('SubprocessClient', () => {
  const {jj, repo, writeFile, removeFile, getWcChangeId, getWcCommitId} =
    newRepo();

  it('fetches repo state after jj git init', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    const state = await client.getWorkspaceState();

    // jj git init creates the initial working copy commit on top of root()
    expect(state.commits.length).toBe(2);
    expect(state.conflictedFiles).toEqual([]);

    const rootCommit = state.commits.find((c) => c.parentIds.length === 0)!;
    expect(rootCommit).toBeDefined();
    // The root commit's commitId and changeId are hardcoded.
    expect(rootCommit.id.hex).toBe('0000000000000000000000000000000000000000');
    expect(rootCommit.changeId.hex).toBe('zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz');
    expect(rootCommit.parentIds).toEqual([]);
    expect(rootCommit.elidedParentIds).toEqual([]);
    expect(rootCommit.active).toBeFalse();
    expect(rootCommit.isWorkingCopyParentCommit).toBeTrue();
    expect(rootCommit.description).toBe('');
    expect(rootCommit.descriptionTitle).toBe('');
    expect(rootCommit.files).toEqual([]);
    expect(rootCommit.createdTime).toBe(0);
    expect(rootCommit.updateTime).toBe(0);
    expect(rootCommit.hasConflict).toBeFalse();
    expect(rootCommit.hasDiverged).toBeFalse();
    expect(rootCommit.isImmutable).toBeTrue();
    expect(rootCommit.displayId).toBe('zzzz');
    expect(rootCommit.highlightedDisplayIdLen).toBeGreaterThan(0);
    expect(rootCommit.bookmarks).toEqual([]);
    expect(rootCommit.changeOffset).toBeUndefined();
    expect([...rootCommit.ancestors]).toEqual([rootCommit.id]);
    expect(rootCommit.workingCopies).toEqual([]);

    const wcCommit = state.commits.find((c) => c.active)!;
    expect(wcCommit).toBeDefined();
    expect(wcCommit.id.hex).toMatch(/^[0-9a-f]{40}$/);
    expect(wcCommit.changeId.hex).toMatch(/^[0-9a-z]{32}$/);
    expect(wcCommit.parentIds.map((p) => p.hex)).toEqual([rootCommit.id.hex]);
    expect(wcCommit.elidedParentIds).toEqual([]);
    expect(wcCommit.childIds).toEqual([]);
    expect(wcCommit.active).toBeTrue();
    expect(wcCommit.isWorkingCopyParentCommit).toBeFalse();
    expect(wcCommit.description).toBe('');
    expect(wcCommit.descriptionTitle).toBe('');
    expect(wcCommit.files).toEqual([]);
    expect(wcCommit.createdTime).toBeGreaterThan(0);
    expect(wcCommit.updateTime).toBeGreaterThan(0);
    expect(wcCommit.hasConflict).toBeFalse();
    expect(wcCommit.hasDiverged).toBeFalse();
    expect(wcCommit.isImmutable).toBeFalse();
    expect(wcCommit.displayId.length).toBeGreaterThanOrEqual(4);
    expect(wcCommit.highlightedDisplayIdLen).toBeGreaterThan(0);
    expect(wcCommit.changeId.hex.startsWith(wcCommit.displayId)).toBeTrue();
    expect(wcCommit.bookmarks).toEqual([]);
    expect(wcCommit.changeOffset).toBeUndefined();
    expect([...wcCommit.ancestors]).toEqual(
      jasmine.arrayWithExactContents([rootCommit.id, wcCommit.id]),
    );
    expect([...wcCommit.descendants]).toEqual([wcCommit.id]);
    expect(wcCommit.workingCopies).toEqual([
      {
        jjWorkspaceId: 'default',
        workspaceRoot: repo.workspaceRoot,
        displayName: 'default',
        currentWorkspace: true,
      },
    ]);

    // Root commit's children and descendants should point to the working copy commit
    expect(rootCommit.childIds.map((c) => c.hex)).toEqual([wcCommit.id.hex]);
    expect([...rootCommit.descendants]).toEqual(
      jasmine.arrayWithExactContents([rootCommit.id, wcCommit.id]),
    );
  });

  it('fetches description after jj describe', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    await jj('describe', '-m', 'Initial commit message');

    const state = await client.getWorkspaceState();
    expect(state.commits.length).toBe(2);
    const wcCommit = state.commits.find((c) => c.active)!;
    expect(wcCommit).toBeDefined();
    expect(wcCommit.description.trim()).toBe('Initial commit message');
    expect(wcCommit.descriptionTitle).toBe('Initial commit message');
    expect(wcCommit.active).toBeTrue();
    expect(wcCommit.hasConflict).toBeFalse();
  });

  it('fetches description with binary data', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    const binaryDescription =
      '\x01\x02\x03\x04\x05\x06\x07\x08\x0b\x0c\x0e\x0f\x10\x11\x12\x13\x14\x15\x16\x17\x18\x19\x1a\x1b\x1c\x1d\x1e\x1f\x7f\x80\xfe\xff binary data';
    await jj('describe', '-m', binaryDescription);

    const state = await client.getWorkspaceState();
    expect(state.commits.length).toBe(2);
    const wcCommit = state.commits.find((c) => c.active)!;
    expect(wcCommit).toBeDefined();
    expect(wcCommit.description.trim()).toBe(binaryDescription);
    expect(wcCommit.active).toBeTrue();
    expect(wcCommit.hasConflict).toBeFalse();
  });

  it('fetches descriptionTitle for multiline description', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    await jj(
      'describe',
      '-m',
      'Initial commit title\n\nMore details on line 3\nMore details on line 4',
    );

    const state = await client.getWorkspaceState();
    const wcCommit = state.commits.find((c) => c.active)!;
    expect(wcCommit).toBeDefined();
    expect(wcCommit.descriptionTitle).toBe('Initial commit title');
    expect(wcCommit.description.trim()).toBe(
      'Initial commit title\n\nMore details on line 3\nMore details on line 4',
    );
  });

  it('fetches repo state with divergent commits and change offset', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    await jj('describe', '-m', 'divergent version 1');
    await jj('describe', '-m', 'divergent version 2', '--at-op', '@-');

    // We should **not** need to run `jj log` here. `getWorkspaceState` should
    // be able to do an unpublished snapshot and realize there is divergence.

    const state = await client.getWorkspaceState();
    expect(await getLog(jj)).toEqual([
      '@  divergent version 1 (divergent)',
      '│ ○  divergent version 2 (divergent)',
      '├─╯',
      '◆  root()',
    ]);
    expect(state.commits.length).toBe(3);

    const divergentCommits = state.commits.filter((c) => c.hasDiverged);
    expect(divergentCommits.length).toBe(2);

    // Both commits share the same changeId but have different commitIds.
    expect(divergentCommits[0].changeId.hex).toBe(
      divergentCommits[1].changeId.hex,
    );
    expect(divergentCommits[0].id.hex).not.toBe(divergentCommits[1].id.hex);

    // Each divergent commit has a valid changeOffset.
    const commit1 = divergentCommits.find((c) => c.changeOffset === 0)!;
    const commit2 = divergentCommits.find((c) => c.changeOffset === 1)!;
    expect(commit1).toBeDefined();
    expect(commit2).toBeDefined();
    const displayIdPrefix = commit1.changeId.hex.substring(0, 4);
    expect(commit1.displayId).toBe(`${displayIdPrefix}/0`);
    expect(commit2.displayId).toBe(`${displayIdPrefix}/1`);
  });

  it('returns the unpublished opHead', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    writeFile('a.txt', 'contents');

    const state = await client.getWorkspaceState();
    expect(
      (await jj('file', 'show', '--at-op', state.opHead.hex, 'a.txt')).stdout,
    ).toEqual('contents');
  });

  it('fetches repo state with conflict', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    writeFile('conflict.txt', 'content version 1');
    await jj('describe', '-m', 'base commit 1');
    const changeId1 = await getWcChangeId();

    await jj('new', 'root()');
    writeFile('conflict.txt', 'content version 2');
    await jj('describe', '-m', 'base commit 2');
    const changeId2 = await getWcChangeId();

    // Create a merge commit with conflict.
    await jj('new', changeId1, changeId2);
    expect(await getLog(jj)).toEqual([
      '@    (no description) (conflict)',
      '├─╮',
      '│ ○  base commit 2',
      '○ │  base commit 1',
      '├─╯',
      '◆  root()',
    ]);

    const state = await client.getWorkspaceState();
    const mergeCommit = state.commits.find((c) => c.active)!;
    expect(mergeCommit).toBeDefined();
    expect(mergeCommit.hasConflict).toBeTrue();
    expect(mergeCommit.hasDiverged).toBeFalse();
    expect(mergeCommit.changeOffset).toBeUndefined();
    expect(mergeCommit.parentIds.length).toBe(2);
    expect(mergeCommit.isWorkingCopyParentCommit).toBeFalse();
  });

  it('snapshots the working copy without publishing an operation', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    // TODO: kevincliao - In the next PR, change getWorkspaceState to return
    // the op log, and replace getOpLog here. This ensures snapshotWithoutIntegrating
    // fails the test even if it passes --ignore-working-copy instead of --no-integrate-operation
    const getOpLog = async () => {
      const {stdout} = await jj(
        '--no-integrate-operation',
        'op',
        'log',
        '--no-graph',
        '--color=never',
        '-T',
        'if(root, "root()", description) ++ "\\n"',
      );
      return stdout.trim().split('\n').filter(Boolean);
    };

    // 1) Checking the op log is clean and contains only N operations (where n is 2).
    await client.getWorkspaceState();
    const initialOps = await getOpLog();
    expect(initialOps.length).toBe(2);
    expect(initialOps).not.toContain('snapshot working copy');

    // 2) Write a file, and check the op log again: it should contain an additional
    // snapshot working copy operation.
    writeFile('test.txt', 'hello');
    await client.getWorkspaceState();
    const dirtyOps = await getOpLog();
    expect(dirtyOps.length).toBe(initialOps.length + 1);
    expect(dirtyOps[0]).toBe('snapshot working copy');

    // 3) Remove the file, and check the op log again: the op log should be clean now.
    removeFile('test.txt');
    await client.getWorkspaceState();
    const cleanOps = await getOpLog();
    // Since the changes have been reverted, the length of the op log should now be back
    // to `initialOps.length`.
    expect(cleanOps.length).toBe(initialOps.length);
    expect(cleanOps).toEqual(initialOps);
    expect(cleanOps).not.toContain('snapshot working copy');
  });

  it('populates ancestors and descendants across multiple commits', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    await jj('describe', '-m', 'Initial commit');
    await jj('new', '-m', 'Commit 1');
    await jj('new', '-m', 'Commit 2');
    expect(await getLog(jj)).toEqual([
      '@  Commit 2',
      '○  Commit 1',
      '○  Initial commit',
      '◆  root()',
    ]);

    const state = await client.getWorkspaceState();
    const rootCommit = state.commits.find((c) => c.parentIds.length === 0)!;
    const initialCommit = state.commits.find(
      (c) => c.description.trim() === 'Initial commit',
    )!;
    const commit1 = state.commits.find(
      (c) => c.description.trim() === 'Commit 1',
    )!;
    const commit2 = state.commits.find(
      (c) => c.description.trim() === 'Commit 2',
    )!;

    expect(initialCommit).toBeDefined();
    expect(commit1).toBeDefined();
    expect(commit2).toBeDefined();

    expect([...rootCommit.ancestors]).toEqual([rootCommit.id]);
    expect([...initialCommit.ancestors]).toEqual(
      jasmine.arrayWithExactContents([rootCommit.id, initialCommit.id]),
    );
    expect([...commit1.ancestors]).toEqual(
      jasmine.arrayWithExactContents([
        rootCommit.id,
        initialCommit.id,
        commit1.id,
      ]),
    );
    expect([...commit2.ancestors]).toEqual(
      jasmine.arrayWithExactContents([
        rootCommit.id,
        initialCommit.id,
        commit1.id,
        commit2.id,
      ]),
    );

    expect([...rootCommit.descendants]).toEqual(
      jasmine.arrayWithExactContents([
        rootCommit.id,
        initialCommit.id,
        commit1.id,
        commit2.id,
      ]),
    );
    expect([...initialCommit.descendants]).toEqual(
      jasmine.arrayWithExactContents([
        initialCommit.id,
        commit1.id,
        commit2.id,
      ]),
    );
    expect([...commit1.descendants]).toEqual(
      jasmine.arrayWithExactContents([commit1.id, commit2.id]),
    );
    expect([...commit2.descendants]).toEqual([commit2.id]);
  });

  it('fetches workingCopies', async () => {
    const secondWorkspaceRoot = path.join(repo.workspaceRoot, 'second');
    const client = new SubprocessClient(repo.workspaceRoot);
    const addedWorkspace = await client.workspaceAdd(secondWorkspaceRoot);
    expect(addedWorkspace).toEqual({
      jjWorkspaceId: 'second',
      // JJ's workspace root resolves symlinks
      workspaceRoot: fs.realpathSync.native(secondWorkspaceRoot),
      displayName: 'second',
      currentWorkspace: false,
    });

    const state = await client.getWorkspaceState();
    expect(await getLog(jj)).toEqual([
      '@  (no description) default@',
      '│ ○  (no description) second@',
      '├─╯',
      '◆  root()',
    ]);
    expect(state.commits.length).toBe(3);

    const rootCommit = state.commits.find((c) => c.parentIds.length === 0)!;
    expect(rootCommit.workingCopies).toEqual([]);

    const defaultWcCommit = state.commits.find((c) => c.active)!;
    expect(defaultWcCommit.workingCopies).toEqual([
      {
        jjWorkspaceId: 'default',
        workspaceRoot: repo.workspaceRoot,
        displayName: 'default',
        currentWorkspace: true,
      },
    ]);

    const secondWcCommit = state.commits.find(
      (c) => !c.active && c.parentIds.length > 0,
    )!;
    expect(secondWcCommit.workingCopies).toEqual([addedWorkspace]);

    // Point both workspaces to the same commit to verify `currentWorkspace`
    // distinguishes the current workspace from another workspace on the same
    // working copy commit.
    await jj('edit', 'second@');
    const sharedState = await client.getWorkspaceState();
    expect(await getLog(jj)).toEqual([
      '@  (no description) default@ second@',
      '◆  root()',
    ]);
    const sharedWcCommit = sharedState.commits.find((c) => c.active)!;
    expect(sharedWcCommit.workingCopies).toEqual([
      {
        jjWorkspaceId: 'default',
        workspaceRoot: repo.workspaceRoot,
        displayName: 'default',
        currentWorkspace: true,
      },
      addedWorkspace,
    ]);
  });

  it('adds workspace when newWorkspaceRoot starts with "-"', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    const addedWorkspace = await client.workspaceAdd('-second');
    expect(addedWorkspace).toEqual({
      jjWorkspaceId: '-second',
      workspaceRoot: fs.realpathSync.native(
        path.join(repo.workspaceRoot, '-second'),
      ),
      displayName: '-second',
      currentWorkspace: false,
    });
  });

  it('fetches modified files (added, modified, deleted, renamed, symlink)', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    writeFile('added.txt', 'added content');
    writeFile('to_modify.txt', 'initial content');
    writeFile('to_delete.txt', 'delete me');
    writeFile('to_rename.txt', 'rename me');
    fs.symlinkSync('added.txt', path.join(repo.workspaceRoot, 'symlink.txt'));
    await jj('describe', '-m', 'c1');

    await jj('new', '-m', 'c2');
    writeFile('to_modify.txt', 'modified content');
    removeFile('to_delete.txt');
    removeFile('to_rename.txt');
    writeFile('renamed.txt', 'rename me');

    const state = await client.getWorkspaceState();
    const c1 = state.commits.find((c) => c.description.trim() === 'c1')!;
    const c2 = state.commits.find((c) => c.description.trim() === 'c2')!;

    expect(c1.files).toEqual([
      {
        path: 'added.txt',
        modificationType: ModificationType.ADDED,
        mergedFileMetadata: Merge.fromResolved({
          fileId: jasmine.any(FileId),
        }),
      },
      {
        path: 'symlink.txt',
        modificationType: ModificationType.ADDED,
        mergedFileMetadata: Merge.fromResolved({
          fileId: jasmine.any(FileId),
        }),
      },
      {
        path: 'to_delete.txt',
        modificationType: ModificationType.ADDED,
        mergedFileMetadata: Merge.fromResolved({
          fileId: jasmine.any(FileId),
        }),
      },
      {
        path: 'to_modify.txt',
        modificationType: ModificationType.ADDED,
        mergedFileMetadata: Merge.fromResolved({
          fileId: jasmine.any(FileId),
        }),
      },
      {
        path: 'to_rename.txt',
        modificationType: ModificationType.ADDED,
        mergedFileMetadata: Merge.fromResolved({
          fileId: jasmine.any(FileId),
        }),
      },
    ]);

    const c1RenameFileId = c1.files
      .find((f) => f.path === 'to_rename.txt')!
      .mergedFileMetadata.asResolved()!.fileId!;
    expect(c1RenameFileId.hex).toMatch(/^[0-9a-f]{40}$/);

    expect(c2.files).toEqual([
      {
        path: 'renamed.txt',
        modificationType: ModificationType.RENAMED,
        mergedFileMetadata: Merge.fromResolved({
          fileId: c1RenameFileId,
        }),
        source: 'to_rename.txt',
      },
      {
        path: 'to_delete.txt',
        modificationType: ModificationType.DELETED,
        mergedFileMetadata: Merge.fromResolved(undefined),
      },
      {
        path: 'to_modify.txt',
        modificationType: ModificationType.MODIFIED,
        mergedFileMetadata: Merge.fromResolved({
          fileId: jasmine.any(FileId),
        }),
      },
    ]);
  });

  it('fetches conflicted files', async () => {
    // Create a conflicted file
    writeFile('conflict.txt', 'base');
    await jj('commit', '-m', 'base');
    writeFile('conflict.txt', 'side1');
    await jj('commit', '-m', 'side1');
    await jj('new', 'subject(base)');
    writeFile('conflict.txt', 'side2');
    await jj('rebase', '-d', 'subject(side1)');

    const client = new SubprocessClient(repo.workspaceRoot);
    const repoState = await client.getWorkspaceState();
    const wcCommit = repoState.commits.find((commit) => commit.active)!;
    const conflictedFile = wcCommit.files.find(
      (file) => file.path === 'conflict.txt',
    )!;
    expect(conflictedFile).toBeDefined();
    expect(conflictedFile.modificationType).toBe(ModificationType.CONFLICTED);
    expect(conflictedFile.mergedFileMetadata.adds.length).toBe(2);
    expect(conflictedFile.mergedFileMetadata.removes.length).toBe(1);
    expect(repoState.conflictedFiles).toEqual([conflictedFile]);

    const [add1, add2] = conflictedFile.mergedFileMetadata.adds;
    const [remove1] = conflictedFile.mergedFileMetadata.removes;
    const decode = (bin: Uint8Array) => new TextDecoder('utf-8').decode(bin);
    expect(
      decode(await client.readFileById(add1!.fileId!, 'conflict.txt')),
    ).toBe('side1');
    expect(
      decode(await client.readFileById(add2!.fileId!, 'conflict.txt')),
    ).toBe('side2');
    expect(
      decode(await client.readFileById(remove1!.fileId!, 'conflict.txt')),
    ).toBe('base');

    // A child working copy commit that inherits the conflict without modifying
    // the file has an empty `files` list, while `repoState.conflictedFiles`
    // still contains the file.
    await jj('new');
    const childRepoState = await client.getWorkspaceState();
    const childWcCommit = childRepoState.commits.find(
      (commit) => commit.active,
    )!;
    expect(childWcCommit.files).toEqual([]);
    expect(childRepoState.conflictedFiles).toEqual([conflictedFile]);
  });

  it('marks non-root commits in immutable_heads() as isImmutable and elides deeper immutable ancestors', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    await jj(
      'config',
      'set',
      '--repo',
      'revset-aliases."immutable_heads()"',
      'bookmarks()',
    );

    writeFile('ancestor.txt', 'ancestor-data');
    await jj('describe', '-m', 'ancestor commit');
    await jj('new', '-m', 'immutable bookmark head');
    writeFile('immutable.txt', 'immutable-data');
    await jj('bookmark', 'set', 'release-v1');
    await jj('new', '-m', 'mutable working copy');
    writeFile('mutable.txt', 'mutable-data');

    const state = await client.getWorkspaceState();
    const ancestorCommit = state.commits.find(
      (c) => c.description.trim() === 'ancestor commit',
    );
    const immutableHeadCommit = state.commits.find(
      (c) => c.description.trim() === 'immutable bookmark head',
    )!;
    const mutableWcCommit = state.commits.find(
      (c) => c.description.trim() === 'mutable working copy',
    )!;

    const rootCommit = state.commits.find((c) => c.parentIds.length === 0)!;

    // Default `jj log` revset (`present(@) | ancestors(immutable_heads().., 2) | present(trunk())`)
    // includes the immutable head parent of mutable commits (`isImmutable: true`)
    // and elides deeper immutable ancestors.
    expect(ancestorCommit).toBeUndefined();
    expect(immutableHeadCommit).toBeDefined();
    expect(immutableHeadCommit.isImmutable).toBeTrue();
    expect(immutableHeadCommit.elidedParentIds).toEqual([rootCommit.id]);
    expect(mutableWcCommit).toBeDefined();
    expect(mutableWcCommit.isImmutable).toBeFalse();
    expect(mutableWcCommit.elidedParentIds).toEqual([]);
  });

  it('excludes transitive elided ancestors in a diamond graph', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);

    await jj('describe', '-m', 'E');
    const idE = await getWcCommitId();
    await jj('new', idE, '-m', 'B');
    const idB = await getWcCommitId();
    await jj('new', idE, '-m', 'c');
    const idC = await getWcCommitId();
    await jj('new', idB, idC, '-m', 'A');
    const idA = await getWcCommitId();

    await jj(
      'config',
      'set',
      '--repo',
      'revsets.log',
      `commit_id(${idA}) | commit_id(${idB}) | commit_id(${idE})`,
    );

    const state = await client.getWorkspaceState();
    const commitA = state.commits.find((c) => c.id.hex === idA)!;
    const commitB = state.commits.find((c) => c.id.hex === idB)!;
    const commitE = state.commits.find((c) => c.id.hex === idE)!;

    expect(commitA.parentIds.map((p) => p.hex)).toEqual(
      jasmine.arrayWithExactContents([idB, idC]),
    );
    // E is already reachable from A via visible direct parent B.
    expect(commitA.elidedParentIds).toEqual([]);
    expect(commitB.elidedParentIds).toEqual([]);
    expect(commitE.elidedParentIds).toEqual([]);
  });

  it('populates elidedParentIds for merges with both visible and elided parents', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);

    await jj('describe', '-m', 'B');
    const idB = await getWcCommitId();
    await jj('new', idB, '-m', 'F');
    const idF = await getWcCommitId();
    await jj('new', idF, '-m', 'c');
    const idC = await getWcCommitId();

    await jj('new', 'root()', '-m', 'G');
    const idG = await getWcCommitId();
    await jj('new', idG, '-m', 'd');
    const idD = await getWcCommitId();

    // M1 merges visible B with hidden d -> visible G (independent branch).
    await jj('new', idB, idD, '-m', 'M1');
    const idM1 = await getWcCommitId();
    // M2 merges visible B with hidden c -> visible F -> visible B.
    await jj('new', idB, idC, '-m', 'M2');
    const idM2 = await getWcCommitId();

    await jj(
      'config',
      'set',
      '--repo',
      'revsets.log',
      [idM1, idM2, idB, idF, idG].map((id) => `commit_id(${id})`).join(' | '),
    );

    const state = await client.getWorkspaceState();
    const commitB = state.commits.find((c) => c.id.hex === idB)!;
    const commitF = state.commits.find((c) => c.id.hex === idF)!;
    const commitG = state.commits.find((c) => c.id.hex === idG)!;
    const commitM1 = state.commits.find((c) => c.id.hex === idM1)!;
    const commitM2 = state.commits.find((c) => c.id.hex === idM2)!;

    expect(commitM1.parentIds.map((p) => p.hex)).toEqual(
      jasmine.arrayWithExactContents([idB, idD]),
    );
    expect(commitM1.elidedParentIds).toEqual([commitG.id]);

    expect(commitM2.parentIds.map((p) => p.hex)).toEqual(
      jasmine.arrayWithExactContents([idB, idC]),
    );
    expect(commitM2.elidedParentIds).toEqual([commitF.id]);
    expect(commitB.elidedParentIds).toEqual([]);
    expect(commitF.elidedParentIds).toEqual([]);
    expect(commitG.elidedParentIds).toEqual([]);
  });

  it('excludes transitive elided ancestors through another elided parent', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);

    await jj('describe', '-m', 'E');
    const idE = await getWcCommitId();
    await jj('new', idE, '-m', 'h1');
    await jj('new', '-m', 'F');
    const idF = await getWcCommitId();
    await jj('new', idF, '-m', 'h2');
    const idH2 = await getWcCommitId();

    await jj('new', idE, '-m', 'h3');
    const idH3 = await getWcCommitId();
    await jj('new', idH2, idH3, '-m', 'A');
    const idA = await getWcCommitId();

    await jj(
      'config',
      'set',
      '--repo',
      'revsets.log',
      `commit_id(${idA}) | commit_id(${idF}) | commit_id(${idE})`,
    );

    const state = await client.getWorkspaceState();
    const commitA = state.commits.find((c) => c.id.hex === idA)!;
    const commitF = state.commits.find((c) => c.id.hex === idF)!;
    const commitE = state.commits.find((c) => c.id.hex === idE)!;

    // E is reachable from A via elided parent F, so A only elides to F.
    expect(commitA.elidedParentIds).toEqual([commitF.id]);
    expect(commitF.elidedParentIds).toEqual([commitE.id]);
    expect(commitE.elidedParentIds).toEqual([]);
  });

  it('populates elidedParentIds for a merge with both an elided parent and a bottom missing parent', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);

    await jj('describe', '-m', 'G');
    const idG = await getWcCommitId();
    await jj('new', idG, '-m', 'd');
    const idD = await getWcCommitId();

    await jj('new', 'root()', '-m', 'u');
    const idU = await getWcCommitId();
    await jj('new', idD, idU, '-m', 'M');
    const idM = await getWcCommitId();

    await jj(
      'config',
      'set',
      '--repo',
      'revsets.log',
      `commit_id(${idM}) | commit_id(${idG})`,
    );

    const state = await client.getWorkspaceState();
    const commitM = state.commits.find((c) => c.id.hex === idM)!;
    const commitG = state.commits.find((c) => c.id.hex === idG)!;

    expect(commitM.parentIds.map((p) => p.hex)).toEqual(
      jasmine.arrayWithExactContents([idD, idU]),
    );
    expect(commitM.elidedParentIds).toEqual([commitG.id]);
    expect(commitG.elidedParentIds).toEqual([]);
  });

  it('does not emit an elided parent when a direct visible parent is also reachable via a hidden parent', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);

    await jj('describe', '-m', 'B');
    const idB = await getWcCommitId();
    await jj('new', idB, '-m', 'c');
    const idC = await getWcCommitId();
    await jj('new', idB, idC, '-m', 'M');
    const idM = await getWcCommitId();

    await jj(
      'config',
      'set',
      '--repo',
      'revsets.log',
      `commit_id(${idM}) | commit_id(${idB})`,
    );

    const state = await client.getWorkspaceState();
    const commitM = state.commits.find((c) => c.id.hex === idM)!;
    const commitB = state.commits.find((c) => c.id.hex === idB)!;

    expect(commitM.parentIds.map((p) => p.hex)).toEqual(
      jasmine.arrayWithExactContents([idB, idC]),
    );
    expect(commitM.elidedParentIds).toEqual([]);
    expect(commitB.elidedParentIds).toEqual([]);
  });

  it('populates elidedParentIds when an unpublished working-copy snapshot is a boundary commit', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);

    await jj('describe', '-m', 'base');
    const idBase = await getWcCommitId();
    await jj('new', '-m', 'hidden mid');
    await jj('new', '-m', 'tip');
    const tipIdBeforeEdit = await getWcCommitId();

    await jj(
      'config',
      'set',
      '--repo',
      'revsets.log',
      `present(@) | commit_id(${idBase})`,
    );

    // Modify the working copy after the last jj command so getWorkspaceState()
    // creates a new unpublished snapshot commit ID for `@`.
    writeFile('unpublished.txt', 'unpublished-data');

    const state = await client.getWorkspaceState();
    const baseCommit = state.commits.find((c) => c.id.hex === idBase)!;
    const wcCommit = state.commits.find((c) => c.active)!;

    expect(wcCommit.id.hex).not.toBe(tipIdBeforeEdit);
    expect(wcCommit.files.map((f) => f.path)).toEqual(['unpublished.txt']);
    expect(wcCommit.elidedParentIds).toEqual([baseCommit.id]);
    expect(baseCommit.elidedParentIds).toEqual([]);
  });

  it('populates elidedParentIds when revsets.log includes hidden commits', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);

    await jj('describe', '-m', 'base');
    const idBase = await getWcCommitId();
    await jj('new', '-m', 'hidden mid');
    const idMid = await getWcCommitId();
    await jj('new', '-m', 'hidden tip');
    const idTip = await getWcCommitId();
    await jj('abandon', idMid, idTip);

    await jj(
      'config',
      'set',
      '--repo',
      'revsets.log',
      `commit_id(${idTip}) | commit_id(${idBase})`,
    );

    const state = await client.getWorkspaceState();
    const baseCommit = state.commits.find((c) => c.id.hex === idBase)!;
    const tipCommit = state.commits.find((c) => c.id.hex === idTip)!;

    expect(tipCommit.parentIds.map((p) => p.hex)).toEqual([idMid]);
    expect(tipCommit.elidedParentIds).toEqual([baseCommit.id]);
    expect(baseCommit.elidedParentIds).toEqual([]);
  });

  it('populates multiple elidedParentIds with multiline and quoted revsets.log', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);

    await jj('describe', '-m', 'A');
    await jj('bookmark', 'set', 'bm-a');
    const idA = await getWcCommitId();
    await jj('new', idA, '-m', 'x');
    const idX = await getWcCommitId();

    await jj('new', 'root()', '-m', 'B');
    await jj('bookmark', 'set', 'bm-b');
    const idB = await getWcCommitId();
    await jj('new', idB, '-m', 'y');
    const idY = await getWcCommitId();

    await jj('new', idX, idY, '-m', 'M');

    await jj(
      'config',
      'set',
      '--repo',
      'revsets.log',
      'present(@) |\nbookmarks(exact:"bm-a") |\nbookmarks(exact:"bm-b")',
    );

    const state = await client.getWorkspaceState();
    const commitA = state.commits.find((c) => c.id.hex === idA)!;
    const commitB = state.commits.find((c) => c.id.hex === idB)!;
    const commitM = state.commits.find((c) => c.active)!;

    expect(commitM.elidedParentIds).toEqual(
      jasmine.arrayWithExactContents([commitA.id, commitB.id]),
    );
    expect(commitA.elidedParentIds).toEqual([]);
    expect(commitB.elidedParentIds).toEqual([]);
  });

  it('populates elidedParentIds for divergent commits', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);

    await jj('describe', '-m', 'base');
    const idBase = await getWcCommitId();
    await jj('new', '-m', 'hidden mid');
    await jj('new', '-m', 'tip');
    await jj('describe', '-m', 'divergent version 1');
    await jj('describe', '-m', 'divergent version 2', '--at-op', '@-');

    const tipChangeId = await getWcChangeId();
    await jj(
      'config',
      'set',
      '--repo',
      'revsets.log',
      `commit_id(${idBase}) | change_id(${tipChangeId})`,
    );

    const state = await client.getWorkspaceState();
    const baseCommit = state.commits.find((c) => c.id.hex === idBase)!;
    const divergentCommits = state.commits.filter((c) => c.hasDiverged);

    expect(divergentCommits.length).toBe(2);
    for (const commit of divergentCommits) {
      expect(commit.elidedParentIds).toEqual([baseCommit.id]);
    }
    expect(baseCommit.elidedParentIds).toEqual([]);
  });

  it('populates hasElidedParent per omitted direct parent and skips hidden merges', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);

    await jj('describe', '-m', 'A');
    const idA = await getWcCommitId();
    await jj('new', idA, '-m', 'O');
    const idO = await getWcCommitId();
    await jj('new', idA, '-m', 'O2');
    const idO2 = await getWcCommitId();

    await jj('new', 'root()', '-m', 'U');
    const idU = await getWcCommitId();

    // Direct merge of a bridged omitted parent (O -> A) and unbridged omitted parent (U).
    await jj('new', idO, idU, '-m', 'M_bridged_and_unbridged');
    const idM1 = await getWcCommitId();
    // Direct merge of two omitted parents that both descend from visible A.
    await jj('new', idO, idO2, '-m', 'M_both_bridged');
    const idM2 = await getWcCommitId();
    // Direct merge of a visible parent (A) and an unbridged omitted parent (U).
    await jj('new', idA, idU, '-m', 'M_visible_and_unbridged');
    const idM3 = await getWcCommitId();
    // Hidden merge H(O, U) beneath a single-parent commit M4: documents the
    // intentional B1 trade-off (evaluating per direct parent sees A under H).
    await jj('new', idO, idU, '-m', 'H_hidden_merge');
    const idH = await getWcCommitId();
    await jj('new', idH, '-m', 'M_hidden_merge_child');
    const idM4 = await getWcCommitId();

    const visibleRevset = [idA, idM1, idM2, idM3, idM4]
      .map((id) => `commit_id(${id})`)
      .join(' | ');
    await jj('config', 'set', '--repo', 'revsets.log', visibleRevset);

    const state = await client.getWorkspaceState();
    const byId = (id: string) => state.commits.find((c) => c.id.hex === id)!;

    expect(byId(idA).elidedParentIds).toEqual([]);
    expect(byId(idA).hasElidedParent).toBeTrue();

    expect(byId(idM1).elidedParentIds).toEqual([byId(idA).id]);
    expect(byId(idM1).hasElidedParent).toBeTrue();

    expect(byId(idM2).elidedParentIds).toEqual([byId(idA).id]);
    expect(byId(idM2).hasElidedParent).toBeFalse();

    expect(byId(idM3).elidedParentIds).toEqual([]);
    expect(byId(idM3).hasElidedParent).toBeTrue();

    expect(byId(idM4).elidedParentIds).toEqual([byId(idA).id]);
    expect(byId(idM4).hasElidedParent).toBeFalse();

    // When root() is visible, every omitted parent reaches a visible ancestor.
    await jj(
      'config',
      'set',
      '--repo',
      'revsets.log',
      `root() | ${visibleRevset}`,
    );
    const withRoot = await client.getWorkspaceState();
    for (const commit of withRoot.commits) {
      expect(commit.hasElidedParent).toBeFalse();
    }
  });

  it('marks all parents of a multi-parent merge working copy commit with isWorkingCopyParentCommit', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    writeFile('alpha.txt', 'alpha-v1');
    await jj('describe', '-m', 'branch alpha');
    const alphaChangeId = await getWcChangeId();

    await jj('new', 'root()', '-m', 'branch beta');
    writeFile('beta.txt', 'beta-v1');
    const betaChangeId = await getWcChangeId();

    await jj('new', alphaChangeId, betaChangeId, '-m', 'merge working copy');

    const state = await client.getWorkspaceState();
    const rootCommit = state.commits.find((c) => c.parentIds.length === 0)!;
    const alphaCommit = state.commits.find(
      (c) => c.description.trim() === 'branch alpha',
    )!;
    const betaCommit = state.commits.find(
      (c) => c.description.trim() === 'branch beta',
    )!;
    const mergeCommit = state.commits.find((c) => c.active)!;

    expect(rootCommit.isWorkingCopyParentCommit).toBeFalse();
    expect(alphaCommit.isWorkingCopyParentCommit).toBeTrue();
    expect(betaCommit.isWorkingCopyParentCommit).toBeTrue();
    expect(mergeCommit.isWorkingCopyParentCommit).toBeFalse();
    expect(alphaCommit.childIds).toEqual([mergeCommit.id]);
    expect(betaCommit.childIds).toEqual([mergeCommit.id]);
  });
});

describe('SubprocessClient with Remote Repo', () => {
  const remote = newRepo();
  const local = newRepo({remote: remote.repo});

  it('fetches local bookmark', async () => {
    const {jj, repo} = local;
    await jj('bookmark', 'set', 'localBookmark');
    const client = new SubprocessClient(repo.workspaceRoot);
    const state = await client.getWorkspaceState();

    expect(state.commits.length).toBe(2);
    const wcCommit = state.commits.find((c) => c.active)!;
    const rootCommit = state.commits.find((c) => c.parentIds.length === 0)!;

    expect(wcCommit.bookmarks).toEqual([
      {
        name: 'localBookmark',
        remote: undefined,
        needsUpload: false,
        isConflicted: false,
      },
    ]);
    expect(rootCommit.bookmarks).toHaveSize(0);
  });

  it('fetches local conflicted bookmark', async () => {
    const {jj, repo, getWcChangeId} = local;
    const c1Id = await getWcChangeId();
    await jj('describe', '-m', 'c1');
    await jj('new', 'root()');
    const c2Id = await getWcChangeId();
    await jj('describe', '-m', 'c2');

    await jj('bookmark', 'set', 'conflictedBookmark', '-r', c1Id);
    await jj('bookmark', 'set', 'conflictedBookmark', '-r', c2Id, '--at-op=@-');

    const client = new SubprocessClient(repo.workspaceRoot);
    const state = await client.getWorkspaceState();
    expect(await getLog(jj)).toEqual([
      '@  c2 conflictedBookmark??',
      '│ ○  c1 conflictedBookmark?? conflictedBookmark@git',
      '├─╯',
      '◆  root()',
    ]);
    expect(state.commits.length).toBe(3);

    const c1 = state.commits.find((c) => c.description.includes('c1'))!;
    const c2 = state.commits.find((c) => c.description.includes('c2'))!;
    const root = state.commits.find((c) => c.parentIds.length === 0)!;

    expect(c1.bookmarks).toEqual([
      {
        name: 'conflictedBookmark',
        remote: undefined,
        needsUpload: false,
        isConflicted: true,
      },
      {
        name: 'conflictedBookmark',
        remote: 'git',
        needsUpload: false,
        isConflicted: false,
      },
    ]);
    expect(c2.bookmarks).toEqual([
      {
        name: 'conflictedBookmark',
        remote: undefined,
        needsUpload: false,
        isConflicted: true,
      },
    ]);
    expect(root.bookmarks).toEqual([]);
  });

  it('fetches local bookmark that does not need upload', async () => {
    await remote.jj('describe', '-m', 'remote commit');
    await remote.jj('bookmark', 'set', 'syncedBookmark');

    await local.jj('git', 'fetch');
    await local.jj('bookmark', 'track', 'syncedBookmark');
    expect(await getLog(local.jj)).toEqual([
      '@  (no description)',
      '│ ○  remote commit syncedBookmark',
      '├─╯',
      '◆  root()',
    ]);

    const client = new SubprocessClient(local.repo.workspaceRoot);
    const state = await client.getWorkspaceState();
    const remoteCommit = state.commits.find(
      (c) => c.description.trim() === 'remote commit',
    )!;
    expect(remoteCommit.bookmarks).toEqual([
      {
        name: 'syncedBookmark',
        remote: undefined,
        needsUpload: false,
        isConflicted: false,
      },
    ]);
  });

  it('fetches local bookmark that needs upload', async () => {
    await remote.jj('describe', '-m', 'remote commit');
    await remote.jj('bookmark', 'set', 'myBookmark');

    await local.jj('git', 'fetch');
    await local.jj('bookmark', 'track', 'myBookmark');

    await local.jj('new', 'myBookmark');
    local.writeFile('file.txt', 'something');
    await local.jj('squash');
    expect(await getLog(local.jj)).toEqual([
      '@  (no description)',
      '○  remote commit myBookmark*',
      '◆  root()',
    ]);

    const client = new SubprocessClient(local.repo.workspaceRoot);
    const state = await client.getWorkspaceState();
    const rewrittenCommit = state.commits.find(
      (c) => c.description.trim() === 'remote commit',
    )!;
    expect(rewrittenCommit.bookmarks).toEqual([
      {
        name: 'myBookmark',
        remote: undefined,
        needsUpload: true,
        isConflicted: false,
      },
    ]);
  });

  it('fetches local and remote bookmark when they point to different commits', async () => {
    await remote.jj('describe', '-m', 'remote commit');
    await remote.jj('bookmark', 'set', 'myBookmark');

    await local.jj('git', 'fetch');
    await local.jj('bookmark', 'track', 'myBookmark');
    await local.jj('edit', 'myBookmark');
    const c1ChangeId = await local.getWcChangeId();
    await local.jj('new');
    const c2ChangeId = await local.getWcChangeId();
    await local.jj('bookmark', 'move', 'myBookmark', '--to', '@');
    expect(await getLog(local.jj)).toEqual([
      '@  (no description) myBookmark*',
      '○  remote commit myBookmark@origin',
      '◆  root()',
    ]);

    const client = new SubprocessClient(local.repo.workspaceRoot);
    const state = await client.getWorkspaceState();

    const c1 = state.commits.find((c) => c.changeId.hex === c1ChangeId)!;
    const c2 = state.commits.find((c) => c.changeId.hex === c2ChangeId)!;
    expect(c1.bookmarks).toEqual([
      {
        name: 'myBookmark',
        remote: 'origin',
        needsUpload: false,
        isConflicted: false,
      },
    ]);
    expect(c2.bookmarks).toEqual([
      {
        name: 'myBookmark',
        remote: undefined,
        needsUpload: true,
        isConflicted: false,
      },
    ]);
  });

  it('populates elidedParentIds across elided immutable history and leaves bottom missing parents empty', async () => {
    await remote.jj('describe', '-m', 'commit A');
    await remote.jj('new', '-m', 'commit B');
    const idB = await remote.getWcCommitId();
    await remote.jj('new', '-m', 'commit C');
    await remote.jj('new', '-m', 'commit D');
    const idD = await remote.getWcCommitId();
    await remote.jj('new', '-m', 'commit E');
    const idE = await remote.getWcCommitId();
    await remote.jj('bookmark', 'set', 'main', '-r', idE);

    await local.jj('git', 'fetch');
    // Moving off local's initial empty `@` on `root()` abandons it, leaving
    // only the two mutable branches and their immutable bases under default
    // `builtin_log()`, `trunk()` (`main@origin`), and `immutable_heads()`.
    await local.jj('new', idB, '-m', 'mutable M1');
    await local.jj('new', idE, '-m', 'mutable M2');

    const client = new SubprocessClient(local.repo.workspaceRoot);
    const state = await client.getWorkspaceState();
    const commitB = state.commits.find((c) => c.id.hex === idB)!;
    const commitE = state.commits.find((c) => c.id.hex === idE)!;
    const commitM1 = state.commits.find(
      (c) => c.description.trim() === 'mutable M1',
    )!;
    const commitM2 = state.commits.find(
      (c) => c.description.trim() === 'mutable M2',
    )!;

    expect(state.commits.length).toBe(4);
    expect(state.commits.find((c) => c.parentIds.length === 0)).toBeUndefined();
    expect(commitB.isImmutable).toBeTrue();
    expect(commitE.isImmutable).toBeTrue();
    expect(commitM1.isImmutable).toBeFalse();
    expect(commitM2.isImmutable).toBeFalse();
    expect(commitM1.elidedParentIds).toEqual([]);
    expect(commitM2.elidedParentIds).toEqual([]);
    // E's direct parent is hidden commit D, and its nearest visible ancestor is B.
    expect(commitE.parentIds.map((p) => p.hex)).toEqual([idD]);
    expect(commitE.elidedParentIds).toEqual([commitB.id]);
    expect(commitE.hasElidedParent).toBeFalse();
    expect(commitM1.hasElidedParent).toBeFalse();
    expect(commitM2.hasElidedParent).toBeFalse();
    // B's parent A is hidden and has no visible ancestor (root() is excluded),
    // and B's childIds only contains its direct child M1 (not elided child E).
    expect(commitB.elidedParentIds).toEqual([]);
    expect(commitB.hasElidedParent).toBeTrue();
    expect(commitB.childIds).toEqual([commitM1.id]);
    // ancestors/descendants ignore elidedParentIds.
    expect(commitE.ancestors.has(commitB.id)).toBeFalse();
    expect(commitB.descendants.has(commitE.id)).toBeFalse();
  });
});

describe('SubprocessClient readFileAtCommit', () => {
  const {jj, repo, writeFile} = newRepo();

  const decode = (bin: Uint8Array | undefined) =>
    new TextDecoder('utf-8').decode(bin);

  it('reads utf-8 data', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    const contents = 'contents';
    writeFile('file.txt', contents);
    const state = await client.getWorkspaceState();
    const wc = state.commits.find((c) => c.active)!;
    expect(
      decode(
        await client.readFileAtCommit(wc.id, state.opHead, 'file.txt', {
          showParent: false,
        }),
      ),
    ).toEqual('contents');
  });

  it('reads file without opId when commit is reachable from head operation', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    const contents = 'contents';
    writeFile('file.txt', contents);
    await jj('status');
    const state = await client.getWorkspaceState();
    const wc = state.commits.find((c) => c.active)!;
    expect(
      decode(
        await client.readFileAtCommit(wc.id, undefined, 'file.txt', {
          showParent: false,
        }),
      ),
    ).toEqual('contents');
  });

  it('reads binary data', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    const binaryData = new Uint8Array([0x00, 0x01, 0x80, 0xfe, 0xff, 0x42]);
    writeFile('binary.bin', binaryData);
    const state = await client.getWorkspaceState();
    const wc = state.commits.find((c) => c.active)!;
    expect(
      await client.readFileAtCommit(wc.id, state.opHead, 'binary.bin', {
        showParent: false,
      }),
    ).toEqual(binaryData);
  });

  it('returns undefined when file does not exist at commit', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    writeFile('new_file.txt', 'contents');
    const state = await client.getWorkspaceState();
    const wc = state.commits.find((c) => c.active)!;

    expect(
      await client.readFileAtCommit(wc.id, state.opHead, 'nonexistent.txt', {
        showParent: false,
      }),
    ).toBeUndefined();
    expect(
      await client.readFileAtCommit(wc.id, state.opHead, 'new_file.txt', {
        showParent: true,
      }),
    ).toBeUndefined();
  });

  it('treats glob and fileset characters in workspacePath literally', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    writeFile('file1.txt', 'file1');
    writeFile('file2.txt', 'file2');
    writeFile('*.txt', 'file-star');

    const state = await client.getWorkspaceState();
    const wc = state.commits.find((c) => c.active)!;
    expect(
      decode(
        await client.readFileAtCommit(wc.id, state.opHead, '*.txt', {
          showParent: false,
        }),
      ),
    ).toEqual('file-star');
  });

  it('handles showParent correctly on non-merge commit', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);

    writeFile('file.txt', 'file-parent');
    await jj('new');
    writeFile('file.txt', 'file-child');

    const state = await client.getWorkspaceState();
    const wcCommitId = state.commits.find((commit) => commit.active)!.id;
    const opHead = state.opHead;

    expect(
      decode(
        await client.readFileAtCommit(wcCommitId, opHead, 'file.txt', {
          showParent: false,
        }),
      ),
    ).toEqual('file-child');
    expect(
      decode(
        await client.readFileAtCommit(wcCommitId, opHead, 'file.txt', {
          showParent: true,
        }),
      ),
    ).toEqual('file-parent');
  });

  it('handles showParent correctly on merge commit', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);

    // Write the parent version.
    writeFile('file1.txt', 'file1-parent');
    await jj('describe', '-m', 'c1');
    await jj('new', 'root()');
    writeFile('file2.txt', 'file2-parent');
    await jj('describe', '-m', 'c2');

    // Write the child version.
    await jj('new', 'visible_heads()');
    writeFile('file1.txt', 'file1-child');
    writeFile('file2.txt', 'file2-child');

    const state = await client.getWorkspaceState();
    const wcCommitId = state.commits.find((commit) => commit.active)!.id;
    const opHead = state.opHead;

    expect(
      decode(
        await client.readFileAtCommit(wcCommitId, opHead, 'file1.txt', {
          showParent: false,
        }),
      ),
    ).toEqual('file1-child');

    // TODO: This should be .toEqual('file1-parent') once the parents_of TODO
    // in subprocess_client.ts is resolved.
    await expectAsync(
      client.readFileAtCommit(wcCommitId, opHead, 'file1.txt', {
        showParent: true,
      }),
    ).toBeRejectedWithError();

    expect(
      decode(
        await client.readFileAtCommit(wcCommitId, opHead, 'file2.txt', {
          showParent: false,
        }),
      ),
    ).toEqual('file2-child');

    // TODO: This should be .toEqual('file2-parent') once the parents_of TODO
    // in subprocess_client.ts is resolved.
    await expectAsync(
      client.readFileAtCommit(wcCommitId, opHead, 'file2.txt', {
        showParent: true,
      }),
    ).toBeRejectedWithError();
  });

  describe('handles large binaries', () => {
    const MiB = 1 * 1024 * 1024;
    const maxBuffer = 0.1 * MiB;

    beforeEach(async () => {
      setMaxBufferForTest(maxBuffer);
      // Disable maximum file size limit.
      await jj('config', 'set', '--repo', 'snapshot.max-new-file-size', '0');
    });
    afterEach(() => {
      resetMaxBufferForTest();
    });

    it('lower than the defined maxBuffer limit', async () => {
      const client = new SubprocessClient(repo.workspaceRoot);
      const largeData = new Uint8Array(maxBuffer);
      for (let i = 0; i < largeData.length; i++) {
        largeData[i] = i & 0xff;
      }
      writeFile('large.bin', largeData);

      const state = await client.getWorkspaceState();
      const wc = state.commits.find((c) => c.active)!;

      const actualLargeData = await client.readFileAtCommit(
        wc.id,
        state.opHead,
        'large.bin',
        {showParent: false},
      );
      expect(actualLargeData).toBeDefined();
      expect(actualLargeData!.byteLength).toBe(largeData.byteLength);
      expect(Buffer.compare(actualLargeData!, largeData)).toBe(0);
    });

    it('larger than maxBuffer limit', async () => {
      const client = new SubprocessClient(repo.workspaceRoot);
      const largeData = new Uint8Array(maxBuffer + 1);
      for (let i = 0; i < largeData.length; i++) {
        largeData[i] = i & 0xff;
      }
      writeFile('large.bin', largeData);

      const state = await client.getWorkspaceState();
      const wc = state.commits.find((c) => c.active)!;

      await expectAsync(
        client.readFileAtCommit(wc.id, state.opHead, 'large.bin', {
          showParent: false,
        }),
      ).toBeRejectedWithError(RangeError, 'stdout maxBuffer length exceeded');
    });
  });

  it('reads file contents at a historical opHead after the commit is rewritten or abandoned', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    writeFile('history.txt', 'version-before-rewrite');
    await jj('describe', '-m', 'historical commit');

    const historicalState = await client.getWorkspaceState();
    const historicalCommit = historicalState.commits.find((c) => c.active)!;

    writeFile('history.txt', 'version-after-rewrite');
    await jj('describe', '-m', 'rewritten commit');
    await jj('abandon');

    const currentState = await client.getWorkspaceState();
    expect(
      currentState.commits.some((c) => c.id.hex === historicalCommit.id.hex),
    ).toBeFalse();

    const recoveredBytes = await client.readFileAtCommit(
      historicalCommit.id,
      historicalState.opHead,
      'history.txt',
      {showParent: false},
    );
    expect(decode(recoveredBytes)).toBe('version-before-rewrite');
  });

  it('reads file contents in nested subdirectories and paths with spaces', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    const nestedDir = path.join(repo.workspaceRoot, 'nested', 'sub dir');
    fs.mkdirSync(nestedDir, {recursive: true});
    writeFile('nested/sub dir/special file.txt', 'nested-content-123');

    const state = await client.getWorkspaceState();
    const wc = state.commits.find((c) => c.active)!;
    const content = await client.readFileAtCommit(
      wc.id,
      state.opHead,
      'nested/sub dir/special file.txt',
      {showParent: false},
    );
    expect(decode(content)).toBe('nested-content-123');
  });
});

describe('SubprocessClient readFileById', () => {
  const {jj, repo, writeFile} = newRepo();

  const decode = (bin: Uint8Array | undefined) =>
    new TextDecoder('utf-8').decode(bin);

  async function getFileId(
    client: SubprocessClient,
    relativePath: string,
  ): Promise<FileId> {
    const state = await client.getWorkspaceState();
    const wcCommit = state.commits.find((c) => c.active)!;
    const file = wcCommit.files.find((f) => f.path === relativePath);
    const fileId = file?.mergedFileMetadata.asResolved()?.fileId;
    if (!fileId) {
      throw new Error(`Failed to find FileId for: ${relativePath}`);
    }
    return fileId;
  }

  it('reads utf-8 data', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    writeFile('file.txt', 'contents');
    const fileId = await getFileId(client, 'file.txt');
    expect(decode(await client.readFileById(fileId, 'file.txt'))).toEqual(
      'contents',
    );
  });

  it('reads binary data', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    const binaryData = new Uint8Array([0x00, 0x01, 0x80, 0xfe, 0xff, 0x42]);
    writeFile('binary.bin', binaryData);
    const fileId = await getFileId(client, 'binary.bin');
    expect(await client.readFileById(fileId, 'binary.bin')).toEqual(binaryData);
  });

  describe('handles large binaries', () => {
    const MiB = 1 * 1024 * 1024;
    const maxBuffer = 0.1 * MiB;

    beforeEach(async () => {
      setMaxBufferForTest(maxBuffer);
      // Disable maximum file size limit.
      await jj('config', 'set', '--repo', 'snapshot.max-new-file-size', '0');
    });
    afterEach(() => {
      resetMaxBufferForTest();
    });

    it('lower than the defined maxBuffer limit', async () => {
      const client = new SubprocessClient(repo.workspaceRoot);
      const largeData = new Uint8Array(maxBuffer);
      for (let i = 0; i < largeData.length; i++) {
        largeData[i] = i & 0xff;
      }
      writeFile('large.bin', largeData);
      const fileId = await getFileId(client, 'large.bin');

      const actualLargeData = await client.readFileById(fileId, 'large.bin');
      expect(actualLargeData).toBeDefined();
      expect(actualLargeData!.byteLength).toBe(largeData.byteLength);
      expect(Buffer.compare(actualLargeData!, largeData)).toBe(0);
    });

    it('larger than maxBuffer limit', async () => {
      const client = new SubprocessClient(repo.workspaceRoot);
      const largeData = new Uint8Array(maxBuffer + 1);
      for (let i = 0; i < largeData.length; i++) {
        largeData[i] = i & 0xff;
      }
      writeFile('large.bin', largeData);
      const fileId = await getFileId(client, 'large.bin');

      await expectAsync(
        client.readFileById(fileId, 'large.bin'),
      ).toBeRejectedWithError(RangeError, 'stdout maxBuffer length exceeded');
    });
  });

  it('reads file by FileId in nested subdirectories', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    fs.mkdirSync(path.join(repo.workspaceRoot, 'deep', 'dir'), {
      recursive: true,
    });
    writeFile('deep/dir/blob.txt', 'blob-payload-xyz');
    const fileId = await getFileId(client, 'deep/dir/blob.txt');
    expect(
      decode(await client.readFileById(fileId, 'deep/dir/blob.txt')),
    ).toEqual('blob-payload-xyz');
  });
});
