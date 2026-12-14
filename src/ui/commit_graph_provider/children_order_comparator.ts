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

import {Commit} from '../../api/api';

/**
 * Comparator that determines the display order of sibling child commits in the
 * commit graph.
 *
 * Ordering priority (earlier in the sorted list appears higher / further left):
 * 1. Immutable commits before mutable commits.
 * 2. Non-empty commits (having modified files or a non-empty description)
 *    before empty commits.
 * 3. Older commits before newer commits (ascending `createdTime`).
 * 4. Ascending `changeId.hex`, then `id.hex` for deterministic tie-breaking.
 */
export function childrenOrderComparator(a: Commit, b: Commit): number {
  if (a.isImmutable && !b.isImmutable) {
    return -1;
  }
  if (!a.isImmutable && b.isImmutable) {
    return 1;
  }
  // Prefer putting empty commits at the bottom. Some users like myself
  // have a group of idle worktrees, and they look nicer if they are all
  // grouped together at the bottom.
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
  // Diverged commits share the same changeId and can have the same createdTime.
  if (a.id.hex !== b.id.hex) {
    return a.id.hex > b.id.hex ? 1 : -1;
  }
  return 0;
}
