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

import {ChangeId, Commit, CommitId, RepoState} from '../../api/api';
import {logAndShowInternalError} from '../../logging/logging';
import {
  BookmarkRef,
  evolveCommitSimplified,
} from '../../utils/commit_evolution';
import {getWorkingCopyCommit} from '../../utils/commit_topology';

/**
 * Returns the commit with the given ID or webview context, or the working copy
 * commit when no ID is provided.
 */
export function getCommit(repoState: RepoState, arg?: unknown): Commit {
  if (!arg) {
    return getWorkingCopyCommit(repoState.commits);
  }
  if (typeof arg === 'object' && 'webview' in arg) {
    if ('commitId' in arg) {
      if (typeof arg['commitId'] !== 'string') {
        throw logAndShowInternalError('Invalid commitId in webview context');
      }
      if (!('changeId' in arg && typeof arg['changeId'] === 'string')) {
        throw logAndShowInternalError('Invalid changeId in webview context');
      }
      if (!('displayId' in arg && typeof arg['displayId'] === 'string')) {
        throw logAndShowInternalError('Invalid displayId in webview context');
      }
      if (!('hasDiverged' in arg && typeof arg['hasDiverged'] === 'boolean')) {
        throw logAndShowInternalError('Invalid hasDiverged in webview context');
      }
      if (!('isImmutable' in arg && typeof arg['isImmutable'] === 'boolean')) {
        throw logAndShowInternalError('Invalid isImmutable in webview context');
      }
      const bookmarks = parseBookmarks(arg);
      return evolveCommitSimplified({
        previouslyUnique: !arg['hasDiverged'],
        commitId: new CommitId(arg['commitId']),
        changeId: new ChangeId(arg['changeId']),
        isImmutable: arg['isImmutable'],
        bookmarks,
        displayId: arg['displayId'],
        currentState: repoState,
        actionType: '',
      });
    } else {
      return getWorkingCopyCommit(repoState.commits);
    }
  }

  let commitIdHex: string;
  if (arg instanceof CommitId) {
    commitIdHex = arg.hex;
  } else if (typeof arg === 'string') {
    commitIdHex = arg;
  } else {
    throw logAndShowInternalError(
      `Incorrect type. Expected string or CommitId as the argument. Instead got: ${typeof arg}`,
    );
  }

  const commit = repoState.commits.find((c) => c.id.hex === commitIdHex);
  if (commit === undefined) {
    throw logAndShowInternalError(
      `Commit ${commitIdHex} does not exist in RepoState`,
    );
  }
  return commit;
}

function parseBookmarks(arg: object): BookmarkRef[] {
  if (!('bookmarks' in arg) || arg['bookmarks'] === undefined) {
    return [];
  }
  const rawBookmarks = arg['bookmarks'];
  if (!Array.isArray(rawBookmarks)) {
    throw logAndShowInternalError('Invalid bookmarks in webview context');
  }
  const bookmarks: BookmarkRef[] = [];
  for (const entry of rawBookmarks) {
    if (
      typeof entry !== 'object' ||
      entry === null ||
      !('name' in entry) ||
      typeof entry['name'] !== 'string'
    ) {
      throw logAndShowInternalError('Invalid bookmarks in webview context');
    }
    const rawRemote = 'remote' in entry ? entry['remote'] : undefined;
    if (rawRemote !== undefined && typeof rawRemote !== 'string') {
      throw logAndShowInternalError('Invalid bookmarks in webview context');
    }
    bookmarks.push({
      name: entry['name'],
      ...(rawRemote !== undefined ? {remote: rawRemote} : {}),
    });
  }
  return bookmarks;
}
