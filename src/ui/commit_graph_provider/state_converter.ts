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

const ELIDED_HASH_PREFIX = 'elided:';
const TERMINAL_ELIDED_HASH = `${ELIDED_HASH_PREFIX}terminal`;
const ELIDED_REVISIONS_LABEL = '(elided revisions)';

/** Returns true iff `hash` identifies a synthetic elided-revisions node. */
export function isElidedCommitHash(hash: string): boolean {
  return hash.startsWith(ELIDED_HASH_PREFIX);
}

interface ChildEdge {
  readonly commit: Commit;
  readonly graphHash: string;
}

function createElidedGraphCommit(
  hash: string,
  childrenHashes: readonly string[],
  label: string,
): CommitGraphCommit {
  return {
    hash,
    childrenHashes,
    shortDescription: label,
    fullDescription: label,
    isImmutable: true,
    isEmpty: true,
    isElidedRevisions: true,
    chips: [],
    displayId: '',
    highlightedDisplayIdLen: 0,
    updateTime: 0,
    isMultiSelected: false,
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

  const childrenMap = new HashMap<CommitId, ChildEdge[]>();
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
      children.push({commit: child, graphHash: child.id.hex});
    }
  }

  const elidedCommits: CommitGraphCommit[] = [];
  for (const commit of repoState.commits) {
    for (const indirectParentId of commit.indirectParentIds ?? []) {
      const parentChildren = childrenMap.get(indirectParentId);
      const seen = seenChildIds.get(indirectParentId);
      if (
        parentChildren === undefined ||
        seen === undefined ||
        seen.has(commit.id.hex)
      ) {
        // Ignore indirect ancestors that are absent or already linked.
        continue;
      }
      seen.add(commit.id.hex);
      const bridgeHash = `${ELIDED_HASH_PREFIX}${indirectParentId.hex}:${commit.id.hex}`;
      parentChildren.push({commit, graphHash: bridgeHash});
      elidedCommits.push(
        createElidedGraphCommit(
          bridgeHash,
          [commit.id.hex],
          ELIDED_REVISIONS_LABEL,
        ),
      );
    }
  }

  const terminalChildren = repoState.commits
    .filter((commit) => commit.hasElidedParent)
    .sort(childrenOrderComparator);
  if (terminalChildren.length > 0) {
    elidedCommits.push(
      createElidedGraphCommit(
        TERMINAL_ELIDED_HASH,
        terminalChildren.map((child) => child.id.hex),
        '',
      ),
    );
  }

  const commitGraphCommits: CommitGraphCommit[] = [];
  for (const [commitId, children] of childrenMap.entries()) {
    const commit = commitsMap.get(commitId);
    if (commit === undefined) {
      throw new Error('Commit not found');
    }
    const sortedChildren = children.sort((a, b) =>
      childrenOrderComparator(a.commit, b.commit),
    );
    commitGraphCommits.push({
      hash: commitId.hex,
      childrenHashes: sortedChildren.map((child) => child.graphHash),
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
  commitGraphCommits.push(...elidedCommits);
  return commitGraphCommits;
}
