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

import {Commit, CommitId, RepoState} from '../../api/api';
import {HashMap} from '../../utils/hashmap';
import {HashSet} from '../../utils/hashset';
import {
  Commit as CommitGraphCommit,
  CommitGraphState,
  RenderMode,
} from '../commit_graph/api/types';

function childrenOrderComparator(a: Commit, b: Commit): number {
  if (a.isImmutable !== b.isImmutable) {
    return a.isImmutable ? -1 : 1;
  }
  // Prefer putting empty commits at the bottom so idle worktrees stay grouped.
  const isEmpty = (commit: Commit) =>
    commit.files.length === 0 && commit.description.length === 0;
  const aIsEmpty = isEmpty(a);
  const bIsEmpty = isEmpty(b);
  if (aIsEmpty && !bIsEmpty) {
    return 1;
  }
  if (!aIsEmpty && bIsEmpty) {
    return -1;
  }

  if (a.createdTime !== b.createdTime) {
    return a.createdTime - b.createdTime;
  }
  // Commits can have the same createdTime if they were created by
  // `jj duplicate`. In that case, just give them a deterministic order.
  if (a.changeId.hex !== b.changeId.hex) {
    return a.changeId.hex > b.changeId.hex ? 1 : -1;
  }
  if (a.id.hex !== b.id.hex) {
    return a.id.hex > b.id.hex ? 1 : -1;
  }
  return 0;
}

/** Converts repository commits into a read-only commit graph state. */
export function createCommitGraphState(
  repoState: RepoState,
  multiSelected: HashSet<CommitId>,
): CommitGraphState {
  return {
    callouts: [],
    commits: createCommitGraphCommits(repoState, multiSelected),
    topBarButtons: [],
    options: {
      showChangeId: true,
      alwaysShowActions: false,
      renderMode: RenderMode.ONE_LINE,
    },
  };
}

function createCommitGraphCommits(
  repoState: RepoState,
  multiSelected: HashSet<CommitId>,
): CommitGraphCommit[] {
  const commitsMap = new HashMap<CommitId, Commit>();
  for (const commit of repoState.commits) {
    commitsMap.set(commit.id, commit);
  }

  const childrenMap = new HashMap<CommitId, Commit[]>();
  const seenChildIds = new HashMap<CommitId, Set<string>>();
  for (const commit of repoState.commits) {
    const children = childrenMap.putIfAbsent(commit.id, []);
    const seen = seenChildIds.putIfAbsent(commit.id, new Set<string>());
    for (const childId of commit.childIds) {
      const child = commitsMap.get(childId);
      if (child === undefined || seen.has(child.id.hex)) {
        // Ignore child commits that are absent or duplicated.
        continue;
      }
      seen.add(child.id.hex);
      children.push(child);
    }
  }

  const commitGraphCommits: CommitGraphCommit[] = [];
  for (const [commitId, children] of childrenMap.entries()) {
    const commit = commitsMap.get(commitId);
    if (commit === undefined) {
      throw new Error('Commit not found');
    }
    const sortedChildren = children.sort(childrenOrderComparator);
    commitGraphCommits.push({
      hash: commitId.hex,
      childrenHashes: sortedChildren.map((child) => child.id.hex),
      shortDescription: commit.descriptionTitle,
      fullDescription: commit.description,
      isImmutable: commit.isImmutable,
      active: commit.active,
      isEmpty: commit.files.length === 0,
      hasConflict: commit.hasConflict,
      hasDiverged: commit.hasDiverged,
      chips: [],
      displayId: commit.displayId,
      changeId: commit.changeId.hex,
      highlightedDisplayIdLen: commit.highlightedDisplayIdLen,
      updateTime: commit.updateTime,
      isMultiSelected: multiSelected.has(commitId),
    });
  }
  return commitGraphCommits;
}
