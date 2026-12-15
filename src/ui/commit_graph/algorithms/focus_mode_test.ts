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
import {countUnfocusedCommits, getFocusedCommits} from './focus_mode';
import {createCommitNodes} from './preprocess';
import {newCommit} from './test_utils';

function newElidedCommit(hash: string, children: string[]) {
  return newCommit(hash, children, {
    isImmutable: true,
    isEmpty: true,
    isElidedRevisions: true,
  });
}

describe('getFocusedCommits', () => {
  it('returns the working copy commit, its ancestors, and its descendants', () => {
    // `p4base-ancestor`, `a`, `b` should be excluded from the result.
    // Graph:
    //  o g
    //  │
    //  o f (working copy commit)
    //  │
    //  │  o h
    //  ├──┘
    //  o──┐ e
    //  │  │
    //  o  │ c
    //  │  │
    //  │  o d
    //  ├──┘
    //  │  o b
    //  ├──┘
    //  ◆ p4base
    //  │  o a
    //  ├──┘
    //  ◆ p4base-ancestor

    const commits = [
      newCommit('p4base-ancestor', ['p4base', 'a'], {
        isImmutable: true,
      }),
      newCommit('a', []),
      newCommit('p4base', ['b', 'c', 'd'], {
        isImmutable: true,
      }),
      newCommit('b', []),
      newCommit('c', ['e']),
      newCommit('d', ['e']),
      newCommit('e', ['f', 'h']),
      newCommit('f', ['g'], {
        active: true,
      }),
      newCommit('g', []),
      newCommit('h', []),
    ];
    expect(getFocusedCommits(commits)).toEqual([
      newCommit('p4base', ['c', 'd'], {
        isImmutable: true,
      }),
      newCommit('c', ['e']),
      newCommit('d', ['e']),
      newCommit('e', ['f', 'h']),
      newCommit('f', ['g'], {
        active: true,
      }),
      newCommit('g', []),
      newCommit('h', []),
    ]);
  });

  it('traverses through bridged elided nodes to mutable and immutable ancestors without dangling bridges', () => {
    // Graph:
    //   o wc (active)
    //   │
    //   ~ elided:mutableAncestor:wc
    //   │
    //   o mutableAncestor    o siblingOfMutable
    //   │                    │
    //   ├────────────────────┘
    //   ~ elided:base:mutableAncestor
    //   │
    //   ◆ base (immutable)   ~ elided:base:trunk -> ◆ trunk (immutable)
    //   │                    o unrelated (mutable)
    //   │
    //   ~ elided:terminal
    const commits = [
      newElidedCommit('elided:terminal', ['base']),
      newCommit(
        'base',
        ['elided:base:mutableAncestor', 'elided:base:trunk', 'unrelated'],
        {
          isImmutable: true,
        },
      ),
      newElidedCommit('elided:base:mutableAncestor', ['mutableAncestor']),
      newElidedCommit('elided:base:trunk', ['trunk']),
      newCommit('trunk', [], {isImmutable: true}),
      newCommit('unrelated', []),
      newCommit('mutableAncestor', [
        'elided:mutableAncestor:wc',
        'siblingOfMutable',
      ]),
      newCommit('siblingOfMutable', []),
      newElidedCommit('elided:mutableAncestor:wc', ['wc']),
      newCommit('wc', [], {active: true}),
    ];

    const focused = getFocusedCommits(commits);
    expect(focused).toEqual([
      newElidedCommit('elided:terminal', ['base']),
      newCommit('base', ['elided:base:mutableAncestor'], {
        isImmutable: true,
      }),
      newElidedCommit('elided:base:mutableAncestor', ['mutableAncestor']),
      newCommit('mutableAncestor', [
        'elided:mutableAncestor:wc',
        'siblingOfMutable',
      ]),
      newCommit('siblingOfMutable', []),
      newElidedCommit('elided:mutableAncestor:wc', ['wc']),
      newCommit('wc', [], {active: true}),
    ]);
    expect(countUnfocusedCommits(commits, focused)).toBe(2);
    expect(createCommitNodes(focused).size).toBe(focused.length);
  });

  it('traverses through bridged elided nodes to descendants of the working copy', () => {
    const commits = [
      newElidedCommit('elided:terminal', ['base']),
      newCommit('base', ['wc'], {isImmutable: true}),
      newCommit('wc', ['elided:wc:desc'], {active: true}),
      newElidedCommit('elided:wc:desc', ['desc']),
      newCommit('desc', []),
    ];

    const focused = getFocusedCommits(commits);
    expect(focused).toEqual(commits);
    expect(countUnfocusedCommits(commits, focused)).toBe(0);
    expect(createCommitNodes(focused).size).toBe(focused.length);
  });

  it('keeps shared elided:terminal for focused roots without pulling in unrelated sibling roots', () => {
    const commits = [
      newElidedCommit('elided:terminal', ['base1', 'base2', 'orphanMutable']),
      newCommit('base1', ['wc', 'unrelatedChild'], {isImmutable: true}),
      newCommit('wc', [], {active: true}),
      newCommit('unrelatedChild', []),
      newCommit('base2', ['otherBranch'], {isImmutable: true}),
      newCommit('otherBranch', []),
      newCommit('orphanMutable', []),
    ];

    const focused = getFocusedCommits(commits);
    expect(focused).toEqual([
      newElidedCommit('elided:terminal', ['base1']),
      newCommit('base1', ['wc'], {isImmutable: true}),
      newCommit('wc', [], {active: true}),
    ]);
    // Only unrelatedChild, base2, otherBranch, and orphanMutable are hidden.
    expect(countUnfocusedCommits(commits, focused)).toBe(4);
    expect(createCommitNodes(focused).size).toBe(focused.length);
  });

  it('does not pull in sibling mutable roots when the working copy itself is a child of elided:terminal', () => {
    const commits = [
      newElidedCommit('elided:terminal', ['wc', 'otherRoot']),
      newCommit('wc', [], {active: true}),
      newCommit('otherRoot', []),
    ];

    const focused = getFocusedCommits(commits);
    expect(focused).toEqual([
      newElidedCommit('elided:terminal', ['wc']),
      newCommit('wc', [], {active: true}),
    ]);
    expect(countUnfocusedCommits(commits, focused)).toBe(1);
  });

  it('keeps per-commit terminal elided stubs for focused commits and excludes unfocused ones without miscounting', () => {
    const commits = [
      newElidedCommit('elided:terminal', ['base']),
      newCommit('base', ['focusedMerge', 'unfocusedMerge'], {
        isImmutable: true,
      }),
      newElidedCommit('elided:terminal:focusedMerge', ['focusedMerge']),
      newElidedCommit('elided:terminal:unfocusedMerge', ['unfocusedMerge']),
      newCommit('focusedMerge', ['wc']),
      newCommit('wc', [], {active: true}),
      newCommit('unfocusedMerge', []),
    ];

    const focused = getFocusedCommits(commits);
    expect(focused).toEqual([
      newElidedCommit('elided:terminal', ['base']),
      newCommit('base', ['focusedMerge'], {isImmutable: true}),
      newElidedCommit('elided:terminal:focusedMerge', ['focusedMerge']),
      newCommit('focusedMerge', ['wc']),
      newCommit('wc', [], {active: true}),
    ]);
    // Only unfocusedMerge is counted; elided:terminal:unfocusedMerge is excluded.
    expect(countUnfocusedCommits(commits, focused)).toBe(1);
    expect(createCommitNodes(focused).size).toBe(focused.length);
  });

  it('reports zero unfocused commits on a standard repo with elided:terminal and no hidden commits', () => {
    const commits = [
      newElidedCommit('elided:terminal', ['base']),
      newCommit('base', ['wc'], {isImmutable: true}),
      newCommit('wc', [], {active: true}),
    ];

    const focused = getFocusedCommits(commits);
    expect(focused).toEqual(commits);
    expect(countUnfocusedCommits(commits, focused)).toBe(0);
  });

  it('excludes elided:terminal when the focused immutable base has a visible immutable parent instead', () => {
    const commits = [
      newElidedCommit('elided:terminal', ['ancestorBase']),
      newCommit('ancestorBase', ['base', 'other'], {isImmutable: true}),
      newCommit('other', []),
      newCommit('base', ['wc'], {isImmutable: true}),
      newCommit('wc', [], {active: true}),
    ];

    const focused = getFocusedCommits(commits);
    expect(focused).toEqual([
      newCommit('base', ['wc'], {isImmutable: true}),
      newCommit('wc', [], {active: true}),
    ]);
    // Only ancestorBase and other are hidden; elided:terminal is not counted.
    expect(countUnfocusedCommits(commits, focused)).toBe(2);
  });
});
