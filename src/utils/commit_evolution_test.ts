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
import {
  Bookmark,
  ChangeId,
  Commit,
  CommitId,
  OperationId,
  RepoState,
} from '../api/api';
import {Logger} from '../logging/logger';
import {removeGlobalLogger, setGlobalLogger} from '../logging/logging';
import {fakeCommit} from '../testing/fakes';
import {installVscode} from '../testing/install_vscode';
import {evolveCommitSimplified} from './commit_evolution';

function makeBookmark(
  partial: Partial<Bookmark> & Pick<Bookmark, 'name'>,
): Bookmark {
  return {
    needsUpload: false,
    isConflicted: false,
    ...partial,
  };
}

function makeRepoState(commits: Commit[]): RepoState {
  return {
    opHead: new OperationId('opHead'),
    commits,
    conflictedFiles: [],
  };
}

describe('evolveCommitSimplified', () => {
  let logger: jasmine.SpyObj<Logger>;

  beforeEach(() => {
    installVscode();
    logger = jasmine.createSpyObj<Logger>('Logger', ['info', 'error']);
    setGlobalLogger(logger);
  });

  afterEach(() => {
    removeGlobalLogger();
  });

  it('returns the evolved commit when change id stays unique', () => {
    const evolved = fakeCommit({
      id: new CommitId('new-id'),
      changeId: new ChangeId('change-1'),
      displayId: 'ch1',
    });

    const result = evolveCommitSimplified({
      previouslyUnique: true,
      commitId: new CommitId('old-id'),
      changeId: new ChangeId('change-1'),
      displayId: 'ch1',
      currentState: makeRepoState([evolved]),
      actionType: 'rebase',
      isImmutable: false,
      bookmarks: [],
    });

    expect(result).toBe(evolved);
  });

  it('throws when a previously unique change diverges', () => {
    const first = fakeCommit({
      id: new CommitId('id-1'),
      changeId: new ChangeId('change-1'),
      displayId: 'ch1/0',
      hasDiverged: true,
    });
    const second = fakeCommit({
      id: new CommitId('id-2'),
      changeId: new ChangeId('change-1'),
      displayId: 'ch1/1',
      hasDiverged: true,
    });

    expect(() =>
      evolveCommitSimplified({
        previouslyUnique: true,
        commitId: new CommitId('id-1'),
        changeId: new ChangeId('change-1'),
        displayId: 'ch1',
        currentState: makeRepoState([first, second]),
        actionType: 'rebase',
        isImmutable: false,
        bookmarks: [],
      }),
    ).toThrowError(/Aborting 'rebase': change ch1 diverged/);
  });

  it('keeps matching commit id when a divergent change stays divergent', () => {
    const first = fakeCommit({
      id: new CommitId('id-1'),
      changeId: new ChangeId('change-1'),
      displayId: 'ch1/0',
      hasDiverged: true,
    });
    const second = fakeCommit({
      id: new CommitId('id-2'),
      changeId: new ChangeId('change-1'),
      displayId: 'ch1/1',
      hasDiverged: true,
    });

    const result = evolveCommitSimplified({
      previouslyUnique: false,
      commitId: new CommitId('id-2'),
      changeId: new ChangeId('change-1'),
      displayId: 'ch1/1',
      currentState: makeRepoState([first, second]),
      actionType: 'rebase',
      isImmutable: false,
      bookmarks: [],
    });

    expect(result).toBe(second);
  });

  it('throws when a divergent change was modified', () => {
    const first = fakeCommit({
      id: new CommitId('id-1-new'),
      changeId: new ChangeId('change-1'),
      displayId: 'ch1/0',
      hasDiverged: true,
    });
    const second = fakeCommit({
      id: new CommitId('id-2-new'),
      changeId: new ChangeId('change-1'),
      displayId: 'ch1/1',
      hasDiverged: true,
    });

    expect(() =>
      evolveCommitSimplified({
        previouslyUnique: false,
        commitId: new CommitId('id-1'),
        changeId: new ChangeId('change-1'),
        displayId: 'ch1/0',
        currentState: makeRepoState([first, second]),
        actionType: 'rebase',
        isImmutable: false,
        bookmarks: [],
      }),
    ).toThrowError(
      /Aborting 'rebase': Diverged change ch1\/0 has been modified/,
    );
  });

  it('returns converged commit by default and throws when failOnConverged is true', () => {
    const converged = fakeCommit({
      id: new CommitId('id-1'),
      changeId: new ChangeId('change-1'),
      displayId: 'ch1',
    });

    const result = evolveCommitSimplified({
      previouslyUnique: false,
      commitId: new CommitId('id-old'),
      changeId: new ChangeId('change-1'),
      displayId: 'ch1/0',
      currentState: makeRepoState([converged]),
      actionType: 'rebase',
      isImmutable: false,
      bookmarks: [],
    });
    expect(result).toBe(converged);

    expect(() =>
      evolveCommitSimplified({
        previouslyUnique: false,
        commitId: new CommitId('id-old'),
        changeId: new ChangeId('change-1'),
        displayId: 'ch1/0',
        currentState: makeRepoState([converged]),
        actionType: 'abandon',
        isImmutable: false,
        bookmarks: [],
        failOnConverged: true,
      }),
    ).toThrowError(/Aborting 'abandon': change ch1\/0 has converged/);
  });

  it('follows local bookmark when an immutable commit change id no longer exists', () => {
    const newBase = fakeCommit({
      id: new CommitId('new-commit'),
      changeId: new ChangeId('new-change'),
      displayId: 'new-display-id',
      isImmutable: true,
      bookmarks: [
        makeBookmark({name: 'main'}),
        makeBookmark({name: 'release'}),
      ],
    });

    const result = evolveCommitSimplified({
      previouslyUnique: true,
      commitId: new CommitId('old-commit'),
      changeId: new ChangeId('old-change'),
      displayId: 'old-display-id',
      currentState: makeRepoState([newBase]),
      actionType: 'new commit',
      isImmutable: true,
      bookmarks: [{name: 'main'}, {name: 'release'}],
    });

    expect(result).toBe(newBase);
  });

  it('follows remote bookmark matching name and remote for an immutable commit', () => {
    const localMain = fakeCommit({
      id: new CommitId('local-main'),
      changeId: new ChangeId('local-change'),
      displayId: 'local-display-id',
      isImmutable: true,
      bookmarks: [makeBookmark({name: 'main'})],
    });
    const newRemoteMain = fakeCommit({
      id: new CommitId('new-remote-main'),
      changeId: new ChangeId('new-remote-change'),
      displayId: 'new-remote-display-id',
      isImmutable: true,
      bookmarks: [makeBookmark({name: 'main', remote: 'origin'})],
    });

    const result = evolveCommitSimplified({
      previouslyUnique: true,
      commitId: new CommitId('old-commit'),
      changeId: new ChangeId('old-change'),
      displayId: 'old-display-id',
      currentState: makeRepoState([localMain, newRemoteMain]),
      actionType: 'new commit',
      isImmutable: true,
      bookmarks: [{name: 'main', remote: 'origin'}],
    });

    expect(result).toBe(newRemoteMain);
  });

  it('keeps the original immutable commit when its change id still exists even if its bookmark moved', () => {
    const oldBaseWithoutBookmark = fakeCommit({
      id: new CommitId('old-commit'),
      changeId: new ChangeId('old-change'),
      displayId: 'old-display-id',
      isImmutable: true,
      bookmarks: [],
    });
    const newBase = fakeCommit({
      id: new CommitId('new-commit'),
      changeId: new ChangeId('new-change'),
      displayId: 'new-display-id',
      isImmutable: true,
      bookmarks: [makeBookmark({name: 'main'})],
    });

    const result = evolveCommitSimplified({
      previouslyUnique: true,
      commitId: new CommitId('old-commit'),
      changeId: new ChangeId('old-change'),
      displayId: 'old-display-id',
      currentState: makeRepoState([oldBaseWithoutBookmark, newBase]),
      actionType: 'new commit',
      isImmutable: true,
      bookmarks: [{name: 'main'}],
    });

    expect(result).toBe(oldBaseWithoutBookmark);
  });

  it('aborts when a mutable commit with a bookmark no longer exists', () => {
    const parentCommit = fakeCommit({
      id: new CommitId('parent-commit'),
      changeId: new ChangeId('parent-change'),
      displayId: 'parent-display-id',
      isImmutable: true,
      bookmarks: [makeBookmark({name: 'my-feature'})],
    });

    expect(() =>
      evolveCommitSimplified({
        previouslyUnique: true,
        commitId: new CommitId('mutable-commit'),
        changeId: new ChangeId('mutable-change'),
        displayId: 'mutable-display-id',
        currentState: makeRepoState([parentCommit]),
        actionType: 'new commit',
        isImmutable: false,
        bookmarks: [{name: 'my-feature'}],
      }),
    ).toThrowError(
      /Aborting 'new commit': change mutable-display-id no longer exists/,
    );
  });

  it('aborts when an immutable commit bookmark moves to a mutable commit', () => {
    const mutableTarget = fakeCommit({
      id: new CommitId('mutable-commit'),
      changeId: new ChangeId('mutable-change'),
      displayId: 'mutable-display-id',
      isImmutable: false,
      bookmarks: [makeBookmark({name: 'main'})],
    });

    expect(() =>
      evolveCommitSimplified({
        previouslyUnique: true,
        commitId: new CommitId('old-commit'),
        changeId: new ChangeId('old-change'),
        displayId: 'old-display-id',
        currentState: makeRepoState([mutableTarget]),
        actionType: 'new commit',
        isImmutable: true,
        bookmarks: [{name: 'main'}],
      }),
    ).toThrowError(
      /Aborting 'new commit': change old-display-id no longer exists/,
    );
  });

  it('aborts when an immutable commit bookmarks split across multiple commits', () => {
    const newMain = fakeCommit({
      id: new CommitId('new-main'),
      changeId: new ChangeId('new-main-change'),
      displayId: 'new-main-id',
      isImmutable: true,
      bookmarks: [makeBookmark({name: 'main'})],
    });
    const newRelease = fakeCommit({
      id: new CommitId('new-release'),
      changeId: new ChangeId('new-release-change'),
      displayId: 'new-release-id',
      isImmutable: true,
      bookmarks: [makeBookmark({name: 'release'})],
    });

    expect(() =>
      evolveCommitSimplified({
        previouslyUnique: true,
        commitId: new CommitId('old-commit'),
        changeId: new ChangeId('old-change'),
        displayId: 'old-display-id',
        currentState: makeRepoState([newMain, newRelease]),
        actionType: 'new commit',
        isImmutable: true,
        bookmarks: [{name: 'main'}, {name: 'release'}],
      }),
    ).toThrowError(
      /Aborting 'new commit': change old-display-id no longer exists/,
    );
  });

  it('aborts when the matching bookmark on the target commit is conflicted', () => {
    const conflictedBase = fakeCommit({
      id: new CommitId('conflicted-commit'),
      changeId: new ChangeId('conflicted-change'),
      displayId: 'conflicted-display-id',
      isImmutable: true,
      bookmarks: [makeBookmark({name: 'main', isConflicted: true})],
    });

    expect(() =>
      evolveCommitSimplified({
        previouslyUnique: true,
        commitId: new CommitId('old-commit'),
        changeId: new ChangeId('old-change'),
        displayId: 'old-display-id',
        currentState: makeRepoState([conflictedBase]),
        actionType: 'new commit',
        isImmutable: true,
        bookmarks: [{name: 'main'}],
      }),
    ).toThrowError(
      /Aborting 'new commit': change old-display-id no longer exists/,
    );
  });
});
