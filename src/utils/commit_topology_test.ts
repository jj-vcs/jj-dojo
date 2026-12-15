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

import {ChangeId, Commit, CommitId, MutableCommit} from '../api/api';
import {SubprocessClient} from '../client/subprocess_client';
import {fakeCommit} from '../testing/fakes';
import {newRepo} from '../testing/new_repo';
import {
  calculateAncestors,
  calculateDescendants,
  getChangeIdToCommitsMap,
  getCommitIdToCommitMap,
  getEvolvedCommit,
  getOnlyWorkingCopyParentCommit,
  getWorkingCopyCommit,
} from './commit_topology';
import {HashSet} from './hashset';

describe('getOnlyWorkingCopyParentCommit', () => {
  const getWcParent = (commits: Commit[]) =>
    getOnlyWorkingCopyParentCommit(commits, getWorkingCopyCommit(commits));

  it('working copy parent not found', () => {
    const commits: Commit[] = [
      fakeCommit({
        id: new CommitId('commit0'),
        parentIds: [new CommitId('commit1')],
      }),
    ];
    expect(() => getWcParent(commits)).toThrow();
  });

  it('one working copy parent', () => {
    const commits: Commit[] = [
      fakeCommit({
        id: new CommitId('commit0'),
        parentIds: [new CommitId('commit1')],
        active: true,
      }),
      fakeCommit({
        id: new CommitId('commit1'),
      }),
    ];
    expect(getWcParent(commits)).toEqual(commits[1]);
  });

  it('multiple working copy parents', () => {
    const commits: Commit[] = [
      fakeCommit({
        id: new CommitId('commit0'),
        parentIds: [new CommitId('commit1'), new CommitId('commit2')],
        active: true,
      }),
      fakeCommit({
        id: new CommitId('commit1'),
      }),
      fakeCommit({
        id: new CommitId('commit2'),
      }),
    ];
    expect(getWcParent(commits)).toBeUndefined();
  });
});

describe('getEvolvedCommit', () => {
  it('commit never changed', () => {
    const originalCommit = fakeCommit({
      id: new CommitId('1'),
      active: false,
    });
    const updatedCommit = fakeCommit({
      id: new CommitId('1'),
      active: true,
    });
    expect(getEvolvedCommit([updatedCommit], originalCommit)).toEqual(
      updatedCommit,
    );
  });

  it('commit changed', () => {
    const originalCommit = fakeCommit({
      id: new CommitId('commit0-original'),
      changeId: new ChangeId('changeId0'),
    });
    const commits: Commit[] = [
      fakeCommit({
        id: new CommitId('commit0-evolved'),
        changeId: new ChangeId('changeId0'),
      }),
      fakeCommit({
        id: new CommitId('commit1'),
        changeId: new ChangeId('changeId1'),
      }),
    ];
    expect(getEvolvedCommit(commits, originalCommit)).toEqual(commits[0]);
  });
});

describe('calculateAncestors', () => {
  it('commit with no parents returns itself', () => {
    const commit0 = fakeCommit({
      id: new CommitId('commit0'),
      parentIds: [],
    });
    const commitMap = getCommitIdToCommitMap([commit0]);
    calculateAncestors(commitMap);

    expect([...commit0.ancestors]).toEqual([commit0.id]);
  });

  it('linear commit chain populates all ancestors including itself', () => {
    const commit0 = fakeCommit({
      id: new CommitId('commit0'),
      parentIds: [],
    });
    const commit1 = fakeCommit({
      id: new CommitId('commit1'),
      parentIds: [commit0.id],
    });
    const commit2 = fakeCommit({
      id: new CommitId('commit2'),
      parentIds: [commit1.id],
    });
    // Pass in reverse topological order (children before parents, matching jj log)
    const commits = [commit2, commit1, commit0];
    const commitMap = getCommitIdToCommitMap(commits);

    calculateAncestors(commitMap);

    expect([...commit0.ancestors]).toEqual([commit0.id]);
    expect([...commit1.ancestors]).toEqual(
      jasmine.arrayWithExactContents([commit0.id, commit1.id]),
    );
    expect([...commit2.ancestors]).toEqual(
      jasmine.arrayWithExactContents([commit0.id, commit1.id, commit2.id]),
    );
  });

  it('diamond commit graph returns union of ancestors without duplicates', () => {
    // root -> branchA -> merge
    // root -> branchB -> merge
    const root = fakeCommit({
      id: new CommitId('root'),
      parentIds: [],
    });
    const branchA = fakeCommit({
      id: new CommitId('branchA'),
      parentIds: [root.id],
    });
    const branchB = fakeCommit({
      id: new CommitId('branchB'),
      parentIds: [root.id],
    });
    const merge = fakeCommit({
      id: new CommitId('merge'),
      parentIds: [branchA.id, branchB.id],
    });
    const commits = [merge, branchA, branchB, root];
    const commitMap = getCommitIdToCommitMap(commits);

    calculateAncestors(commitMap);

    expect([...root.ancestors]).toEqual([root.id]);
    expect([...branchA.ancestors]).toEqual(
      jasmine.arrayWithExactContents([root.id, branchA.id]),
    );
    expect([...branchB.ancestors]).toEqual(
      jasmine.arrayWithExactContents([root.id, branchB.id]),
    );
    expect([...merge.ancestors]).toEqual(
      jasmine.arrayWithExactContents([
        root.id,
        branchA.id,
        branchB.id,
        merge.id,
      ]),
    );
  });

  it('commit with external/public base parent not in commitMap retains parent', () => {
    const externalParent = new CommitId('external-public-base');
    const commit0 = fakeCommit({
      id: new CommitId('commit0'),
      parentIds: [externalParent],
    });
    const commitMap = getCommitIdToCommitMap([commit0]);

    calculateAncestors(commitMap);

    expect([...commit0.ancestors]).toEqual(
      jasmine.arrayWithExactContents([commit0.id, externalParent]),
    );
  });

  it('does not include descendants or commits on separate branches', () => {
    const root = fakeCommit({
      id: new CommitId('root'),
      parentIds: [],
    });
    const branchA = fakeCommit({
      id: new CommitId('branchA'),
      parentIds: [root.id],
    });
    const branchB = fakeCommit({
      id: new CommitId('branchB'),
      parentIds: [root.id],
    });
    const childA = fakeCommit({
      id: new CommitId('childA'),
      parentIds: [branchA.id],
    });
    const commits = [childA, branchA, branchB, root];
    const commitMap = getCommitIdToCommitMap(commits);

    calculateAncestors(commitMap);

    expect([...branchA.ancestors]).toEqual(
      jasmine.arrayWithExactContents([root.id, branchA.id]),
    );
  });

  it('reuses already calculated ancestors from parent commits (dynamic programming)', () => {
    const rootId = new CommitId('root');
    const parentAId = new CommitId('parentA');
    const parentA = fakeCommit({
      id: parentAId,
      parentIds: [rootId],
      ancestors: new HashSet<CommitId>([rootId, parentAId]),
    });
    const child = fakeCommit({
      id: new CommitId('child'),
      parentIds: [parentAId],
    });
    // root is intentionally not in the commit map to prove parentA's ancestors were reused
    const commitMap = getCommitIdToCommitMap([child, parentA]);

    calculateAncestors(commitMap);

    expect([...child.ancestors]).toEqual(
      jasmine.arrayWithExactContents([rootId, parentAId, child.id]),
    );
  });

  it('ignores elidedParentIds', () => {
    const elidedGrandparent = fakeCommit({
      id: new CommitId('elidedGrandparent'),
      parentIds: [],
    });
    const elidedBase = fakeCommit({
      id: new CommitId('elidedBase'),
      parentIds: [elidedGrandparent.id],
    });
    const missingParent = new CommitId('missingParent');
    const commit = fakeCommit({
      id: new CommitId('commit'),
      parentIds: [missingParent],
      elidedParentIds: [elidedBase.id],
    });
    const commitMap = getCommitIdToCommitMap([
      elidedGrandparent,
      elidedBase,
      commit,
    ]);

    calculateAncestors(commitMap);

    expect([...commit.ancestors]).toEqual(
      jasmine.arrayWithExactContents([commit.id, missingParent]),
    );
  });

  it('handles deep commit histories iteratively without stack overflow', () => {
    const count = 2000;
    const commits: MutableCommit[] = [];
    for (let i = count - 1; i >= 0; i--) {
      commits.push(
        fakeCommit({
          id: new CommitId(`commit-${i}`),
          parentIds: i > 0 ? [new CommitId(`commit-${i - 1}`)] : [],
        }),
      );
    }
    const commitMap = getCommitIdToCommitMap(commits);
    calculateAncestors(commitMap);

    const lastCommit = commits[0];
    expect(lastCommit.ancestors.size()).toBe(count);
    expect(lastCommit.ancestors.has(new CommitId('commit-0'))).toBeTrue();
    expect(
      lastCommit.ancestors.has(new CommitId(`commit-${count - 1}`)),
    ).toBeTrue();
  });
});

describe('calculateDescendants', () => {
  it('commit with no children returns itself', () => {
    const commit0 = fakeCommit({
      id: new CommitId('commit0'),
      childIds: [],
    });
    const commitMap = getCommitIdToCommitMap([commit0]);
    calculateDescendants(commitMap);

    expect([...commit0.descendants]).toEqual([commit0.id]);
  });

  it('linear commit chain populates all descendants including itself', () => {
    const commit2 = fakeCommit({
      id: new CommitId('commit2'),
      childIds: [],
    });
    const commit1 = fakeCommit({
      id: new CommitId('commit1'),
      childIds: [commit2.id],
    });
    const commit0 = fakeCommit({
      id: new CommitId('commit0'),
      childIds: [commit1.id],
    });
    // Pass parents before children to verify child descendants are computed first
    const commits = [commit0, commit1, commit2];
    const commitMap = getCommitIdToCommitMap(commits);

    calculateDescendants(commitMap);

    expect([...commit2.descendants]).toEqual([commit2.id]);
    expect([...commit1.descendants]).toEqual(
      jasmine.arrayWithExactContents([commit1.id, commit2.id]),
    );
    expect([...commit0.descendants]).toEqual(
      jasmine.arrayWithExactContents([commit0.id, commit1.id, commit2.id]),
    );
  });

  it('diamond commit graph returns union of descendants without duplicates', () => {
    // root -> branchA -> merge
    // root -> branchB -> merge
    const merge = fakeCommit({
      id: new CommitId('merge'),
      childIds: [],
    });
    const branchA = fakeCommit({
      id: new CommitId('branchA'),
      childIds: [merge.id],
    });
    const branchB = fakeCommit({
      id: new CommitId('branchB'),
      childIds: [merge.id],
    });
    const root = fakeCommit({
      id: new CommitId('root'),
      childIds: [branchA.id, branchB.id],
    });
    const commits = [root, branchA, branchB, merge];
    const commitMap = getCommitIdToCommitMap(commits);

    calculateDescendants(commitMap);

    expect([...merge.descendants]).toEqual([merge.id]);
    expect([...branchA.descendants]).toEqual(
      jasmine.arrayWithExactContents([branchA.id, merge.id]),
    );
    expect([...branchB.descendants]).toEqual(
      jasmine.arrayWithExactContents([branchB.id, merge.id]),
    );
    expect([...root.descendants]).toEqual(
      jasmine.arrayWithExactContents([
        root.id,
        branchA.id,
        branchB.id,
        merge.id,
      ]),
    );
  });

  it('commit with child not in commitMap retains child', () => {
    const externalChild = new CommitId('external-child');
    const commit0 = fakeCommit({
      id: new CommitId('commit0'),
      childIds: [externalChild],
    });
    const commitMap = getCommitIdToCommitMap([commit0]);

    calculateDescendants(commitMap);

    expect([...commit0.descendants]).toEqual(
      jasmine.arrayWithExactContents([commit0.id, externalChild]),
    );
  });

  it('does not include ancestors or commits on separate branches', () => {
    const childA = fakeCommit({
      id: new CommitId('childA'),
      childIds: [],
    });
    const branchA = fakeCommit({
      id: new CommitId('branchA'),
      childIds: [childA.id],
    });
    const branchB = fakeCommit({
      id: new CommitId('branchB'),
      childIds: [],
    });
    const root = fakeCommit({
      id: new CommitId('root'),
      childIds: [branchA.id, branchB.id],
    });
    const commits = [root, branchA, branchB, childA];
    const commitMap = getCommitIdToCommitMap(commits);

    calculateDescendants(commitMap);

    expect([...branchA.descendants]).toEqual(
      jasmine.arrayWithExactContents([branchA.id, childA.id]),
    );
  });

  it('reuses already calculated descendants from child commits (dynamic programming)', () => {
    const grandchildId = new CommitId('grandchild');
    const childAId = new CommitId('childA');
    const childA = fakeCommit({
      id: childAId,
      childIds: [grandchildId],
      descendants: new HashSet<CommitId>([grandchildId, childAId]),
    });
    const parent = fakeCommit({
      id: new CommitId('parent'),
      childIds: [childAId],
    });
    // grandchild is intentionally not in the commit map to prove childA's descendants were reused
    const commitMap = getCommitIdToCommitMap([parent, childA]);

    calculateDescendants(commitMap);

    expect([...parent.descendants]).toEqual(
      jasmine.arrayWithExactContents([parent.id, childAId, grandchildId]),
    );
  });

  it('ignores elidedParentIds', () => {
    const elidedBase = fakeCommit({
      id: new CommitId('elidedBase'),
      childIds: [],
    });
    const child = fakeCommit({
      id: new CommitId('child'),
      childIds: [],
    });
    const missingParent = new CommitId('missingParent');
    const commit = fakeCommit({
      id: new CommitId('commit'),
      parentIds: [missingParent],
      elidedParentIds: [elidedBase.id],
      childIds: [child.id],
    });
    const commitMap = getCommitIdToCommitMap([elidedBase, commit, child]);

    calculateDescendants(commitMap);

    expect([...elidedBase.descendants]).toEqual([elidedBase.id]);
    expect([...commit.descendants]).toEqual(
      jasmine.arrayWithExactContents([commit.id, child.id]),
    );
  });

  it('handles deep commit histories iteratively without stack overflow', () => {
    const count = 2000;
    const commits: MutableCommit[] = [];
    for (let i = 0; i < count; i++) {
      commits.push(
        fakeCommit({
          id: new CommitId(`commit-${i}`),
          childIds: i < count - 1 ? [new CommitId(`commit-${i + 1}`)] : [],
        }),
      );
    }
    const commitMap = getCommitIdToCommitMap(commits);
    calculateDescendants(commitMap);

    const firstCommit = commits[0];
    expect(firstCommit.descendants.size()).toBe(count);
    expect(firstCommit.descendants.has(new CommitId('commit-0'))).toBeTrue();
    expect(
      firstCommit.descendants.has(new CommitId(`commit-${count - 1}`)),
    ).toBeTrue();
  });
});

describe('commit_topology with real jj CLI', () => {
  const {jj, repo, writeFile, getWcChangeId} = newRepo();

  it('resolves getWorkingCopyCommit and getOnlyWorkingCopyParentCommit across single-parent and merge commits', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    await jj('describe', '-m', 'parent commit');
    await jj('new', '-m', 'child working copy');
    const childChangeId = await getWcChangeId();

    const singleParentState = await client.getWorkspaceState();
    const singleParentCommits = [...singleParentState.commits];
    const wcCommit = getWorkingCopyCommit(singleParentCommits);
    expect(wcCommit.description.trim()).toBe('child working copy');

    const onlyParent = getOnlyWorkingCopyParentCommit(
      singleParentCommits,
      wcCommit,
    );
    expect(onlyParent).toBeDefined();
    expect(onlyParent!.description.trim()).toBe('parent commit');

    await jj('new', 'root()', '-m', 'second branch');
    const secondBranchChangeId = await getWcChangeId();
    await jj('new', childChangeId, secondBranchChangeId, '-m', 'merge wc');

    const mergeState = await client.getWorkspaceState();
    const mergeCommits = [...mergeState.commits];
    const mergeWc = getWorkingCopyCommit(mergeCommits);
    expect(mergeWc.description.trim()).toBe('merge wc');
    expect(
      getOnlyWorkingCopyParentCommit(mergeCommits, mergeWc),
    ).toBeUndefined();
  });

  it('tracks commit evolution across jj describe, divergence, and jj abandon via getEvolvedCommit and getChangeIdToCommitsMap', async () => {
    const client = new SubprocessClient(repo.workspaceRoot);
    writeFile('evolve.txt', 'v1');
    await jj('describe', '-m', 'v1 description');

    const stateV1 = await client.getWorkspaceState();
    const originalCommit = getWorkingCopyCommit([...stateV1.commits]);

    await jj('describe', '-m', 'v2 description');
    const stateV2 = await client.getWorkspaceState();
    const evolvedCommit = getEvolvedCommit(
      [...stateV2.commits],
      originalCommit,
    );
    expect(evolvedCommit).toBeDefined();
    expect(evolvedCommit!.id.hex).not.toBe(originalCommit.id.hex);
    expect(evolvedCommit!.changeId.hex).toBe(originalCommit.changeId.hex);
    expect(evolvedCommit!.description.trim()).toBe('v2 description');

    // Create divergence on the same ChangeId using --at-op=@-
    await jj('describe', '-m', 'v3 divergent', '--at-op', '@-');
    const stateDivergent = await client.getWorkspaceState();
    const changeMap = getChangeIdToCommitsMap([...stateDivergent.commits]);
    expect(changeMap.get(originalCommit.changeId)?.length).toBe(2);
    expect(
      getEvolvedCommit([...stateDivergent.commits], originalCommit),
    ).toBeUndefined();

    // Abandon one divergent offset (/0) so divergence resolves to the remaining revision
    await jj('abandon', `${originalCommit.changeId.hex}/0`);
    const stateResolvedDivergence = await client.getWorkspaceState();
    const survivingCommit = getEvolvedCommit(
      [...stateResolvedDivergence.commits],
      originalCommit,
    );
    expect(survivingCommit).toBeDefined();
    expect(survivingCommit!.changeId.hex).toBe(originalCommit.changeId.hex);
    expect(survivingCommit!.hasDiverged).toBeFalse();

    // Abandon the remaining revision for originalCommit.changeId
    await jj('abandon', `change_id(${originalCommit.changeId.hex})`);
    const stateAbandoned = await client.getWorkspaceState();
    expect(
      getEvolvedCommit([...stateAbandoned.commits], originalCommit),
    ).toBeUndefined();
  });
});
