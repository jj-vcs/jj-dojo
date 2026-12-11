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
import {ChangeId, CommitId, OperationId, RepoState} from '../../api/api';
import {fakeCommit} from '../../testing/fakes';
import {HashSet} from '../../utils/hashset';
import {createCommitNodes} from '../commit_graph/algorithms/preprocess';
import {createCommitGraphState, isElidedCommitHash} from './state_converter';

function makeRepoState(commits: RepoState['commits']): RepoState {
  return {
    opHead: new OperationId('op-1'),
    commits,
    conflictedFiles: [],
  };
}

describe('createCommitGraphState', () => {
  it('omits elided nodes when no commit has indirect or elided parents', () => {
    const rootId = new CommitId('0000');
    const wcId = new CommitId('1111');
    const state = createCommitGraphState(
      makeRepoState([
        fakeCommit({
          id: rootId,
          changeId: new ChangeId('aaaa1111'),
          displayId: 'aaaa',
          childIds: [wcId],
          isImmutable: true,
        }),
        fakeCommit({
          id: wcId,
          changeId: new ChangeId('bbbb2222'),
          displayId: 'bbbb',
          parentIds: [rootId],
          active: true,
        }),
      ]),
      new HashSet<CommitId>(),
    );

    expect(state.commits.some((c) => c.isElidedRevisions)).toBeFalse();
    expect(state.commits.map((c) => c.hash)).toEqual(['0000', '1111']);
    expect(state.commits.map((c) => c.changeId)).toEqual([
      'aaaa1111',
      'bbbb2222',
    ]);
  });

  it('orders immutable and divergent siblings independently of input order', () => {
    const rootId = new CommitId('0000');
    const olderImm = fakeCommit({
      id: new CommitId('1111'),
      changeId: new ChangeId('imm-a'),
      description: 'older',
      createdTime: 10,
      isImmutable: true,
    });
    const newerImm = fakeCommit({
      id: new CommitId('2222'),
      changeId: new ChangeId('imm-b'),
      description: 'newer',
      createdTime: 20,
      isImmutable: true,
    });
    const divergentLow = fakeCommit({
      id: new CommitId('3333'),
      changeId: new ChangeId('same-change'),
      description: 'dup',
      createdTime: 30,
    });
    const divergentHigh = fakeCommit({
      id: new CommitId('4444'),
      changeId: new ChangeId('same-change'),
      description: 'dup',
      createdTime: 30,
    });

    const forward = createCommitGraphState(
      makeRepoState([
        fakeCommit({
          id: rootId,
          childIds: [
            olderImm.id,
            newerImm.id,
            divergentLow.id,
            divergentHigh.id,
          ],
          isImmutable: true,
        }),
        olderImm,
        newerImm,
        divergentLow,
        divergentHigh,
      ]),
      new HashSet<CommitId>(),
    );
    const reversed = createCommitGraphState(
      makeRepoState([
        fakeCommit({
          id: rootId,
          childIds: [
            divergentHigh.id,
            divergentLow.id,
            newerImm.id,
            olderImm.id,
          ],
          isImmutable: true,
        }),
        divergentHigh,
        divergentLow,
        newerImm,
        olderImm,
      ]),
      new HashSet<CommitId>(),
    );

    const expected = ['1111', '2222', '3333', '4444'];
    expect(
      forward.commits.find((c) => c.hash === '0000')!.childrenHashes,
    ).toEqual(expected);
    expect(
      reversed.commits.find((c) => c.hash === '0000')!.childrenHashes,
    ).toEqual(expected);
  });

  it('inserts labeled bridging nodes per indirect edge ordered by the target child commit', () => {
    const baseId = new CommitId('aaaa');
    const trunkId = new CommitId('dddd');
    const wcId = new CommitId('eeee');
    const state = createCommitGraphState(
      makeRepoState([
        fakeCommit({
          id: baseId,
          changeId: new ChangeId('base'),
          childIds: [wcId],
          isImmutable: true,
          hasElidedParent: true,
        }),
        fakeCommit({
          id: wcId,
          changeId: new ChangeId('wc'),
          parentIds: [baseId],
          active: true,
        }),
        fakeCommit({
          id: trunkId,
          changeId: new ChangeId('trunk'),
          indirectParentIds: [baseId],
          isImmutable: true,
        }),
      ]),
      new HashSet<CommitId>(),
    );

    const byHash = new Map(state.commits.map((c) => [c.hash, c]));
    const bridgeHash = 'elided:aaaa:dddd';
    const bridge = byHash.get(bridgeHash)!;

    expect(bridge).toBeDefined();
    expect(isElidedCommitHash(bridgeHash)).toBeTrue();
    expect(isElidedCommitHash('aaaa')).toBeFalse();
    expect(bridge.isElidedRevisions).toBeTrue();
    expect(bridge.isImmutable).toBeTrue();
    expect(bridge.changeId).toBeUndefined();
    expect(bridge.shortDescription).toBe('(elided revisions)');
    expect(bridge.fullDescription).toBe('(elided revisions)');
    expect(bridge.displayId).toBe('');
    expect(bridge.childrenHashes).toEqual(['dddd']);
    // Immutable trunk bridge sorts ahead of mutable working copy child.
    expect(byHash.get('aaaa')!.childrenHashes).toEqual([bridgeHash, 'eeee']);
  });

  it('collapses multiple terminal elided parents into a single unlabeled node', () => {
    const branchAId = new CommitId('aaaa');
    const branchBId = new CommitId('bbbb');
    const state = createCommitGraphState(
      makeRepoState([
        fakeCommit({
          id: branchAId,
          changeId: new ChangeId('ch-a'),
          createdTime: 100,
          hasElidedParent: true,
        }),
        fakeCommit({
          id: branchBId,
          changeId: new ChangeId('ch-b'),
          createdTime: 200,
          hasElidedParent: true,
        }),
      ]),
      new HashSet<CommitId>(),
    );

    const elidedNodes = state.commits.filter((c) => c.isElidedRevisions);
    expect(elidedNodes.length).toBe(1);
    expect(elidedNodes[0].shortDescription).toBe('');
    expect(elidedNodes[0].fullDescription).toBe('');
    expect(elidedNodes[0].displayId).toBe('');
    expect(elidedNodes[0].changeId).toBeUndefined();
    expect(elidedNodes[0].isImmutable).toBeTrue();
    expect(elidedNodes[0].childrenHashes).toEqual(['aaaa', 'bbbb']);
  });

  it('ignores absent indirect parents, deduplicates repeated edges, and passes preprocess layout', () => {
    const baseAId = new CommitId('aaaa');
    const baseBId = new CommitId('bbbb');
    const missingId = new CommitId('ffff');
    const mergeId = new CommitId('cccc');
    const wcId = new CommitId('dddd');
    const state = createCommitGraphState(
      makeRepoState([
        fakeCommit({
          id: baseAId,
          changeId: new ChangeId('ch-a'),
          childIds: [wcId, wcId],
          isImmutable: true,
          hasElidedParent: true,
        }),
        fakeCommit({
          id: baseBId,
          changeId: new ChangeId('ch-b'),
          isImmutable: true,
          hasElidedParent: true,
        }),
        fakeCommit({
          id: mergeId,
          changeId: new ChangeId('ch-c'),
          indirectParentIds: [baseAId, baseAId, baseBId, missingId],
          hasElidedParent: true,
        }),
        fakeCommit({
          id: wcId,
          changeId: new ChangeId('ch-d'),
          parentIds: [baseAId],
          indirectParentIds: [baseAId],
          active: true,
        }),
      ]),
      new HashSet<CommitId>(),
    );

    const byHash = new Map(state.commits.map((c) => [c.hash, c]));
    expect(byHash.get('aaaa')!.childrenHashes).toEqual([
      'elided:aaaa:cccc',
      'dddd',
    ]);
    expect(byHash.get('bbbb')!.childrenHashes).toEqual(['elided:bbbb:cccc']);
    expect(byHash.has('elided:ffff:cccc')).toBeFalse();
    expect(byHash.has('elided:aaaa:dddd')).toBeFalse();

    const nodes = createCommitNodes(state.commits);
    expect(nodes.size).toBe(state.commits.length);
  });
});
