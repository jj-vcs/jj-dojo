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
import {ChangeId, CommitFile, CommitId, ModificationType} from '../../api/api';
import {fakeCommit} from '../../testing/fakes';
import {Merge} from '../../utils/merge';
import {childrenOrderComparator} from './children_order_comparator';

function fakeCommitFile(path = 'a.txt'): CommitFile {
  return {
    path,
    modificationType: ModificationType.MODIFIED,
    mergedFileMetadata: Merge.fromResolved({}),
  };
}

describe('childrenOrderComparator', () => {
  it('places immutable commits before mutable commits', () => {
    const immutableEmptyNewer = fakeCommit({
      id: new CommitId('imm'),
      changeId: new ChangeId('zzz'),
      isImmutable: true,
      createdTime: 500,
    });
    const mutableNonEmptyOlder = fakeCommit({
      id: new CommitId('mut'),
      changeId: new ChangeId('aaa'),
      isImmutable: false,
      description: 'feature',
      files: [fakeCommitFile()],
      createdTime: 100,
    });

    expect(
      childrenOrderComparator(immutableEmptyNewer, mutableNonEmptyOlder),
    ).toBeLessThan(0);
    expect(
      childrenOrderComparator(mutableNonEmptyOlder, immutableEmptyNewer),
    ).toBeGreaterThan(0);

    const commits = [mutableNonEmptyOlder, immutableEmptyNewer];
    commits.sort(childrenOrderComparator);
    expect(commits.map((c) => c.id.hex)).toEqual(['imm', 'mut']);
  });

  it('orders two immutable commits using the remaining criteria', () => {
    const immOlder = fakeCommit({
      id: new CommitId('imm-old'),
      changeId: new ChangeId('b'),
      isImmutable: true,
      description: 'older immutable',
      createdTime: 100,
    });
    const immNewer = fakeCommit({
      id: new CommitId('imm-new'),
      changeId: new ChangeId('a'),
      isImmutable: true,
      description: 'newer immutable',
      createdTime: 200,
    });
    const immEmpty = fakeCommit({
      id: new CommitId('imm-empty'),
      changeId: new ChangeId('0'),
      isImmutable: true,
      createdTime: 50,
    });

    expect(childrenOrderComparator(immOlder, immNewer)).toBeLessThan(0);
    expect(childrenOrderComparator(immNewer, immOlder)).toBeGreaterThan(0);
    expect(childrenOrderComparator(immNewer, immEmpty)).toBeLessThan(0);
    expect(childrenOrderComparator(immEmpty, immNewer)).toBeGreaterThan(0);

    const commits = [immEmpty, immNewer, immOlder];
    commits.sort(childrenOrderComparator);
    expect(commits.map((c) => c.id.hex)).toEqual([
      'imm-old',
      'imm-new',
      'imm-empty',
    ]);
  });

  it('places commits with a description before empty commits', () => {
    const withDescription = fakeCommit({
      id: new CommitId('described'),
      changeId: new ChangeId('zzz'),
      description: 'work in progress',
      createdTime: 500,
    });
    const empty = fakeCommit({
      id: new CommitId('empty'),
      changeId: new ChangeId('aaa'),
      createdTime: 100,
    });

    expect(childrenOrderComparator(withDescription, empty)).toBeLessThan(0);
    expect(childrenOrderComparator(empty, withDescription)).toBeGreaterThan(0);
  });

  it('places commits with modified files before empty commits', () => {
    const withFiles = fakeCommit({
      id: new CommitId('has-files'),
      changeId: new ChangeId('zzz'),
      files: [fakeCommitFile()],
      createdTime: 500,
    });
    const empty = fakeCommit({
      id: new CommitId('empty'),
      changeId: new ChangeId('aaa'),
      createdTime: 100,
    });

    expect(childrenOrderComparator(withFiles, empty)).toBeLessThan(0);
    expect(childrenOrderComparator(empty, withFiles)).toBeGreaterThan(0);
  });

  it('places commits with both files and description before empty commits', () => {
    const nonEmpty = fakeCommit({
      id: new CommitId('non-empty'),
      changeId: new ChangeId('zzz'),
      description: 'change',
      files: [fakeCommitFile()],
      createdTime: 500,
    });
    const empty = fakeCommit({
      id: new CommitId('empty'),
      changeId: new ChangeId('aaa'),
      createdTime: 100,
    });

    expect(childrenOrderComparator(nonEmpty, empty)).toBeLessThan(0);
    expect(childrenOrderComparator(empty, nonEmpty)).toBeGreaterThan(0);
  });

  it('treats file-only and description-only commits equally as non-empty', () => {
    const olderFilesOnly = fakeCommit({
      id: new CommitId('older-files'),
      files: [fakeCommitFile()],
      createdTime: 100,
    });
    const newerDescriptionOnly = fakeCommit({
      id: new CommitId('newer-desc'),
      description: 'desc',
      createdTime: 200,
    });
    const olderDescriptionOnly = fakeCommit({
      id: new CommitId('older-desc'),
      description: 'desc',
      createdTime: 100,
    });
    const newerFilesOnly = fakeCommit({
      id: new CommitId('newer-files'),
      files: [fakeCommitFile()],
      createdTime: 200,
    });

    expect(
      childrenOrderComparator(olderFilesOnly, newerDescriptionOnly),
    ).toBeLessThan(0);
    expect(
      childrenOrderComparator(newerDescriptionOnly, olderFilesOnly),
    ).toBeGreaterThan(0);
    expect(
      childrenOrderComparator(olderDescriptionOnly, newerFilesOnly),
    ).toBeLessThan(0);
    expect(
      childrenOrderComparator(newerFilesOnly, olderDescriptionOnly),
    ).toBeGreaterThan(0);
  });

  it('orders non-empty commits by ascending createdTime', () => {
    const commits = [
      fakeCommit({
        id: new CommitId('c3'),
        changeId: new ChangeId('a'),
        description: 'third',
        createdTime: 300,
      }),
      fakeCommit({
        id: new CommitId('c1'),
        changeId: new ChangeId('c'),
        description: 'first',
        createdTime: 100,
      }),
      fakeCommit({
        id: new CommitId('c2'),
        changeId: new ChangeId('b'),
        description: 'second',
        createdTime: 200,
      }),
    ];

    commits.sort(childrenOrderComparator);
    expect(commits.map((c) => c.id.hex)).toEqual(['c1', 'c2', 'c3']);
  });

  it('orders empty commits by ascending createdTime', () => {
    const commits = [
      fakeCommit({
        id: new CommitId('e3'),
        changeId: new ChangeId('a'),
        createdTime: 300,
      }),
      fakeCommit({
        id: new CommitId('e1'),
        changeId: new ChangeId('c'),
        createdTime: 100,
      }),
      fakeCommit({
        id: new CommitId('e2'),
        changeId: new ChangeId('b'),
        createdTime: 200,
      }),
    ];

    commits.sort(childrenOrderComparator);
    expect(commits.map((c) => c.id.hex)).toEqual(['e1', 'e2', 'e3']);
  });

  it('breaks createdTime ties by ascending changeId.hex', () => {
    const commits = [
      fakeCommit({
        id: new CommitId('id-1'),
        changeId: new ChangeId('ccc'),
        description: 'dup',
        createdTime: 100,
      }),
      fakeCommit({
        id: new CommitId('id-3'),
        changeId: new ChangeId('aaa'),
        description: 'dup',
        createdTime: 100,
      }),
      fakeCommit({
        id: new CommitId('id-2'),
        changeId: new ChangeId('bbb'),
        description: 'dup',
        createdTime: 100,
      }),
    ];

    expect(childrenOrderComparator(commits[1], commits[2])).toBeLessThan(0);
    expect(childrenOrderComparator(commits[2], commits[1])).toBeGreaterThan(0);

    commits.sort(childrenOrderComparator);
    expect(commits.map((c) => c.changeId.hex)).toEqual(['aaa', 'bbb', 'ccc']);
  });

  it('breaks identical changeId and createdTime ties by ascending id.hex', () => {
    const divergedB = fakeCommit({
      id: new CommitId('commit-b'),
      changeId: new ChangeId('same-change'),
      description: 'diverged',
      createdTime: 100,
    });
    const divergedA = fakeCommit({
      id: new CommitId('commit-a'),
      changeId: new ChangeId('same-change'),
      description: 'diverged',
      createdTime: 100,
    });

    expect(childrenOrderComparator(divergedA, divergedB)).toBeLessThan(0);
    expect(childrenOrderComparator(divergedB, divergedA)).toBeGreaterThan(0);

    const commits = [divergedB, divergedA];
    commits.sort(childrenOrderComparator);
    expect(commits.map((c) => c.id.hex)).toEqual(['commit-a', 'commit-b']);
  });

  it('returns 0 when comparing identical commits', () => {
    const immutable = fakeCommit({
      id: new CommitId('imm'),
      changeId: new ChangeId('imm'),
      isImmutable: true,
      description: 'main',
      createdTime: 100,
    });
    const nonEmpty = fakeCommit({
      id: new CommitId('non-empty'),
      changeId: new ChangeId('non-empty'),
      description: 'change',
      files: [fakeCommitFile()],
      createdTime: 200,
    });
    const empty = fakeCommit({
      id: new CommitId('empty'),
      changeId: new ChangeId('empty'),
      createdTime: 300,
    });

    expect(childrenOrderComparator(immutable, immutable)).toBe(0);
    expect(childrenOrderComparator(nonEmpty, nonEmpty)).toBe(0);
    expect(childrenOrderComparator(empty, empty)).toBe(0);
  });

  it('sorts a mixed set of commits consistently regardless of initial order', () => {
    const expected = [
      fakeCommit({
        id: new CommitId('imm-non-empty-old'),
        changeId: new ChangeId('z'),
        isImmutable: true,
        description: 'immutable 1',
        createdTime: 100,
      }),
      fakeCommit({
        id: new CommitId('imm-non-empty-new'),
        changeId: new ChangeId('a'),
        isImmutable: true,
        description: 'immutable 2',
        createdTime: 200,
      }),
      fakeCommit({
        id: new CommitId('imm-empty'),
        changeId: new ChangeId('0'),
        isImmutable: true,
        createdTime: 50,
      }),
      fakeCommit({
        id: new CommitId('non-empty-files-old'),
        changeId: new ChangeId('z'),
        files: [fakeCommitFile()],
        createdTime: 100,
      }),
      fakeCommit({
        id: new CommitId('non-empty-tie-id-1'),
        changeId: new ChangeId('a'),
        description: 'diverged 1',
        createdTime: 200,
      }),
      fakeCommit({
        id: new CommitId('non-empty-tie-id-2'),
        changeId: new ChangeId('a'),
        description: 'diverged 2',
        createdTime: 200,
      }),
      fakeCommit({
        id: new CommitId('non-empty-tie-change-b'),
        changeId: new ChangeId('b'),
        description: 'feature',
        files: [fakeCommitFile('b.txt')],
        createdTime: 200,
      }),
      fakeCommit({
        id: new CommitId('empty-old'),
        changeId: new ChangeId('z'),
        createdTime: 50,
      }),
      fakeCommit({
        id: new CommitId('empty-tie-a'),
        changeId: new ChangeId('a'),
        createdTime: 150,
      }),
      fakeCommit({
        id: new CommitId('empty-tie-b'),
        changeId: new ChangeId('b'),
        createdTime: 150,
      }),
    ];

    const expectedIds = expected.map((c) => c.id.hex);

    const forward = [...expected].sort(childrenOrderComparator);
    expect(forward.map((c) => c.id.hex)).toEqual(expectedIds);

    const reversed = [...expected].reverse().sort(childrenOrderComparator);
    expect(reversed.map((c) => c.id.hex)).toEqual(expectedIds);

    const interleaved = [
      expected[9],
      expected[2],
      expected[5],
      expected[0],
      expected[7],
      expected[4],
      expected[8],
      expected[1],
      expected[6],
      expected[3],
    ].sort(childrenOrderComparator);
    expect(interleaved.map((c) => c.id.hex)).toEqual(expectedIds);
  });

  it('satisfies reflexivity, anti-symmetry, and transitivity across all commit combinations', () => {
    const commits = [
      fakeCommit({
        id: new CommitId('imm-1'),
        changeId: new ChangeId('b'),
        isImmutable: true,
        description: 'imm',
        createdTime: 100,
      }),
      fakeCommit({
        id: new CommitId('imm-2'),
        changeId: new ChangeId('a'),
        isImmutable: true,
        createdTime: 100,
      }),
      fakeCommit({
        id: new CommitId('mut-files'),
        changeId: new ChangeId('a'),
        files: [fakeCommitFile()],
        createdTime: 100,
      }),
      fakeCommit({
        id: new CommitId('mut-desc-1'),
        changeId: new ChangeId('a'),
        description: 'd',
        createdTime: 100,
      }),
      fakeCommit({
        id: new CommitId('mut-desc-1'),
        changeId: new ChangeId('a'),
        description: 'd',
        createdTime: 100,
      }),
      fakeCommit({
        id: new CommitId('mut-desc-2'),
        changeId: new ChangeId('a'),
        description: 'd',
        createdTime: 100,
      }),
      fakeCommit({
        id: new CommitId('mut-desc-later'),
        changeId: new ChangeId('a'),
        description: 'd',
        createdTime: 200,
      }),
      fakeCommit({
        id: new CommitId('empty-1'),
        changeId: new ChangeId('a'),
        createdTime: 50,
      }),
      fakeCommit({
        id: new CommitId('empty-2'),
        changeId: new ChangeId('b'),
        createdTime: 50,
      }),
    ];

    for (const a of commits) {
      expect(childrenOrderComparator(a, a)).toBe(0);
      for (const b of commits) {
        const ab = Math.sign(childrenOrderComparator(a, b));
        const ba = Math.sign(childrenOrderComparator(b, a));
        expect(ab + ba).toBe(0);
        for (const c of commits) {
          const bc = Math.sign(childrenOrderComparator(b, c));
          const ac = Math.sign(childrenOrderComparator(a, c));
          if (ab < 0 && bc < 0) {
            expect(ac).toBeLessThan(0);
          }
          if (ab === 0 && bc === 0) {
            expect(ac).toBe(0);
          }
        }
      }
    }
  });
});
