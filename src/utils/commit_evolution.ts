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

import {ChangeId, Commit, CommitId, RepoState} from '../api/api';
import {logAndShowUserError} from '../logging/logging';

/** Identifies a local or remote bookmark when following a moved immutable commit. */
export interface BookmarkRef {
  readonly name: string;
  readonly remote?: string;
}

/**
 * Resolves how a previously observed commit evolved in `currentState`.
 */
export function evolveCommitSimplified(data: {
  previouslyUnique: boolean;
  commitId: CommitId;
  changeId: ChangeId;
  displayId: string;
  currentState: RepoState;
  actionType: string;
  isImmutable: boolean;
  bookmarks: readonly BookmarkRef[];
  failOnConverged?: boolean;
}): Commit {
  const {
    previouslyUnique,
    commitId,
    changeId,
    displayId,
    currentState,
    actionType,
    isImmutable,
    bookmarks,
    failOnConverged = false,
  } = data;

  const currentCommits = currentState.commits.filter(
    (commit) => commit.changeId.hex === changeId.hex,
  );
  if (currentCommits.length === 0) {
    if (isImmutable && bookmarks.length > 0) {
      const evolvedByBookmark = findUniqueImmutableCommitByBookmarks(
        currentState.commits,
        bookmarks,
      );
      if (evolvedByBookmark !== undefined) {
        return evolvedByBookmark;
      }
    }
    throw logAndShowUserError(
      `Aborting '${actionType}': change ${displayId} no longer exists`,
    );
  }
  const currentlyUnique = currentCommits.length === 1;

  if (previouslyUnique) {
    if (currentlyUnique) {
      return currentCommits[0];
    } else {
      throw logAndShowUserError(
        `Aborting '${actionType}': change ${displayId} diverged`,
      );
    }
  }

  if (currentlyUnique) {
    if (failOnConverged) {
      throw logAndShowUserError(
        `Aborting '${actionType}': change ${displayId} has converged. Cannot determine if abandoning the now-converged change was intentional.`,
      );
    }
    return currentCommits[0];
  }

  // ChangeId is not unique before and after.
  // Only proceed if the commit id has not changed.
  const commit = currentCommits.find(
    (commit) => commit.id.hex === commitId.hex,
  );
  if (commit !== undefined) {
    // The commit id has not changed.
    return commit;
  }
  throw logAndShowUserError(
    `Aborting '${actionType}': Diverged change ${displayId} has been modified`,
  );
}

function findUniqueImmutableCommitByBookmarks(
  commits: readonly Commit[],
  bookmarks: readonly BookmarkRef[],
): Commit | undefined {
  let matchedCommit: Commit | undefined;
  for (const commit of commits) {
    if (!commit.isImmutable) {
      continue;
    }
    const hasMatchingBookmark = commit.bookmarks.some(
      (commitBookmark) =>
        !commitBookmark.isConflicted &&
        bookmarks.some(
          (target) =>
            commitBookmark.name === target.name &&
            commitBookmark.remote === target.remote,
        ),
    );
    if (hasMatchingBookmark) {
      if (matchedCommit !== undefined) {
        return undefined;
      }
      matchedCommit = commit;
    }
  }
  return matchedCommit;
}
