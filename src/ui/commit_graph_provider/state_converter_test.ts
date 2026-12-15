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
import {installVscode} from '../../testing/install_vscode';
import {HashSet} from '../../utils/hashset';
import {createCommitNodes} from '../commit_graph/algorithms/preprocess';
import {isElidedCommitHash, StateConverter} from './state_converter';

function makeRepoState(commits: RepoState['commits']): RepoState {
  return {
    opHead: new OperationId('op-1'),
    commits,
    conflictedFiles: [],
  };
}

describe('StateConverter elided revisions', () => {
  let converter: StateConverter;

  beforeEach(() => {
    installVscode();
    converter = new StateConverter();
  });

  it('emits no elided nodes when no commit has elidedParentIds or hasElidedParent', () => {
    const rootId = new CommitId('0000');
    const childId = new CommitId('1111');
    const state = converter.createCommitGraphState(
      makeRepoState([
        fakeCommit({
          id: rootId,
          changeId: new ChangeId('root'),
          childIds: [childId],
          isImmutable: true,
        }),
        fakeCommit({
          id: childId,
          changeId: new ChangeId('wc'),
          parentIds: [rootId],
          active: true,
        }),
      ]),
      new HashSet<CommitId>(),
    );

    expect(state.commits.some((c) => c.isElidedRevisions)).toBeFalse();
    expect(state.commits.map((c) => c.hash)).toEqual(['0000', '1111']);
  });

  it('inserts labeled bridging nodes per elidedParentId edge ordered by the target child commit', () => {
    const baseId = new CommitId('aaaa');
    const trunkId = new CommitId('dddd');
    const wcId = new CommitId('eeee');
    const state = converter.createCommitGraphState(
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
          elidedParentIds: [baseId],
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
    expect(bridge.shortDescription).toBe('(elided revisions)');
    expect(bridge.fullDescription).toBe('(elided revisions)');
    expect(bridge.displayId).toBe('');
    expect(bridge.childrenHashes).toEqual(['dddd']);
    // Immutable trunk bridge sorts ahead of mutable working copy child.
    expect(byHash.get('aaaa')!.childrenHashes).toEqual([bridgeHash, 'eeee']);
  });

  it('collapses multiple root terminal elided parents into one unlabeled node sorted by child order', () => {
    const branchAId = new CommitId('aaaa');
    const branchBId = new CommitId('bbbb');
    const state = converter.createCommitGraphState(
      makeRepoState([
        fakeCommit({
          id: branchBId,
          changeId: new ChangeId('ch-b'),
          createdTime: 200,
          hasElidedParent: true,
        }),
        fakeCommit({
          id: branchAId,
          changeId: new ChangeId('ch-a'),
          createdTime: 100,
          hasElidedParent: true,
        }),
      ]),
      new HashSet<CommitId>(),
    );

    const elidedNodes = state.commits.filter((c) => c.isElidedRevisions);
    expect(elidedNodes.length).toBe(1);
    expect(elidedNodes[0].hash).toBe('elided:terminal');
    expect(elidedNodes[0].shortDescription).toBe('');
    expect(elidedNodes[0].fullDescription).toBe('');
    expect(elidedNodes[0].displayId).toBe('');
    expect(elidedNodes[0].isImmutable).toBeTrue();
    expect(elidedNodes[0].childrenHashes).toEqual(['aaaa', 'bbbb']);
  });

  it('deduplicates repeated hasElidedParent commits before building elided:terminal', () => {
    const baseId = new CommitId('aaaa');
    const state = converter.createCommitGraphState(
      makeRepoState([
        fakeCommit({
          id: baseId,
          changeId: new ChangeId('ch-a'),
          hasElidedParent: true,
        }),
        fakeCommit({
          id: baseId,
          changeId: new ChangeId('ch-a'),
          isImmutable: true,
          hasElidedParent: true,
        }),
      ]),
      new HashSet<CommitId>(),
    );

    const byHash = new Map(state.commits.map((c) => [c.hash, c]));
    expect(byHash.get('elided:terminal')!.childrenHashes).toEqual(['aaaa']);
    expect(createCommitNodes(state.commits).size).toBe(state.commits.length);
  });

  it('ignores absent elided parents, deduplicates edges, emits per-commit terminal stubs for commits with visible elided parents, and preserves base column layout', () => {
    const baseAId = new CommitId('aaaa');
    const baseBId = new CommitId('bbbb');
    const missingId = new CommitId('ffff');
    const mergeId = new CommitId('cccc');
    const wcId = new CommitId('dddd');
    const state = converter.createCommitGraphState(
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
          elidedParentIds: [baseAId, baseAId, baseBId, missingId],
          hasElidedParent: true,
        }),
        fakeCommit({
          id: wcId,
          changeId: new ChangeId('ch-d'),
          parentIds: [baseAId],
          elidedParentIds: [baseAId],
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

    // Base commits with no visible parent share `elided:terminal`, while
    // `mergeId` (which already has visible elided parents) gets a per-commit
    // terminal stub.
    expect(byHash.get('elided:terminal')!.childrenHashes).toEqual([
      'aaaa',
      'bbbb',
    ]);
    const perCommitTerminal = byHash.get('elided:terminal:cccc')!;
    expect(perCommitTerminal).toBeDefined();
    expect(isElidedCommitHash(perCommitTerminal.hash)).toBeTrue();
    expect(perCommitTerminal.isElidedRevisions).toBeTrue();
    expect(perCommitTerminal.shortDescription).toBe('');
    expect(perCommitTerminal.childrenHashes).toEqual(['cccc']);

    const nodes = createCommitNodes(state.commits);
    expect(nodes.size).toBe(state.commits.length);
    // Immutable base spines stay at column 0 and 1 instead of being shifted right.
    expect(nodes.get('elided:terminal')!.x).toBe(0);
    expect(nodes.get('aaaa')!.x).toBe(0);
    expect(nodes.get('bbbb')!.x).toBe(1);
    expect(nodes.get('elided:terminal:cccc')!.x).toBeGreaterThan(0);
  });

  it('emits a per-commit terminal stub when a commit has both a visible direct parent and hasElidedParent', () => {
    const baseId = new CommitId('aaaa');
    const mergeId = new CommitId('bbbb');
    const state = converter.createCommitGraphState(
      makeRepoState([
        fakeCommit({
          id: baseId,
          changeId: new ChangeId('ch-a'),
          childIds: [mergeId],
          isImmutable: true,
          hasElidedParent: true,
        }),
        fakeCommit({
          id: mergeId,
          changeId: new ChangeId('ch-b'),
          parentIds: [baseId],
          hasElidedParent: true,
        }),
      ]),
      new HashSet<CommitId>(),
    );

    const byHash = new Map(state.commits.map((c) => [c.hash, c]));
    expect(byHash.get('elided:terminal')!.childrenHashes).toEqual(['aaaa']);
    expect(byHash.get('elided:terminal:bbbb')!.childrenHashes).toEqual([
      'bbbb',
    ]);

    const nodes = createCommitNodes(state.commits);
    expect(nodes.size).toBe(state.commits.length);
    expect(nodes.get('aaaa')!.x).toBe(0);
    expect(nodes.get('bbbb')!.x).toBe(0);
    expect(nodes.get('elided:terminal:bbbb')!.x).toBe(1);
  });
});
