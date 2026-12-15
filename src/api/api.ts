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

import * as vscode from 'vscode';
import {HashMapKey} from '../utils/hashmap';
import {HashSet, ReadonlyHashSet} from '../utils/hashset';
import {Merge} from '../utils/merge';

/** A unique ID for a commit. */
export class CommitId implements HashMapKey {
  constructor(readonly hex: string) {}
  toString() {
    return this.hex;
  }
}

/** The change ID of a commit. */
export class ChangeId implements HashMapKey {
  constructor(readonly hex: string) {}
  toString() {
    return this.hex;
  }
}

/** A unique ID for an operation. */
export class OperationId implements HashMapKey {
  constructor(readonly hex: string) {}
  toString() {
    return this.hex;
  }
}

/** A unique ID for a file. */
export class FileId implements HashMapKey {
  constructor(readonly hex: string) {}
  toString() {
    return this.hex;
  }
}

/** A single commit in the commit history. */
export interface Commit {
  readonly id: CommitId;
  readonly changeId: ChangeId;

  readonly parentIds: readonly CommitId[];

  /**
   * Nearest ancestors present in `RepoState.commits` that are reachable only
   * through direct parents absent from `RepoState.commits` (excluding direct
   * parents and ancestors already reachable transitively through another
   * visible or elided parent).
   */
  readonly elidedParentIds: readonly CommitId[];

  /**
   * True iff this commit has a hidden direct parent with no ancestor in
   * `RepoState.commits`, so the graph should render a trailing `~` beneath it
   * (unlike `elidedParentIds`, which bridge to a visible ancestor via
   * `~ (elided revisions)`).
   *
   * Example (only `A` and `M` are in `RepoState.commits`; `O`, `U`, `root` are
   * hidden):
   * ```
   *   @  M             elidedParentIds: [A], hasElidedParent: true
   *   ├─╮
   *   ○ │ O (hidden)   <- reaches visible `A` (bridged)
   *   │ ○ U (hidden)   <- reaches no visible commit (trailing `~`)
   *   ◆ │ A            elidedParentIds: [],  hasElidedParent: true
   *   ├─╯
   *   ◆ root (hidden)
   * ```
   *
   * Note: Only direct parents are checked, so a hidden merge `H(O, U)` under
   * `M` reports `false` because `H` reaches `A`.
   */
  readonly hasElidedParent?: boolean;

  readonly childIds: readonly CommitId[];

  /** True iff the commit is the working copy commit. */
  readonly active: boolean;

  /** True iff the commit is (any of) the parents of the current working copy commit. */
  readonly isWorkingCopyParentCommit: boolean;

  /** The full unmodified description of the commit. */
  readonly description: string;

  /**
   * The title of the commit description. Usually this is the first line of the description.
   * The implementation may strip common metadata phrases from the description, so it can
   * be different from the first line of the description.
   */
  readonly descriptionTitle: string;

  /**
   * Optional hover tooltip text for the commit. When omitted, UI callers fall
   * back to `description`.
   */
  readonly tooltip?: string;

  /**
   * The files that are modified in this commit.
   */
  readonly files: CommitFile[];

  /**
   * The commit's last updated timestamp (milliseconds since epoch).
   * This is set from the committer timestamp and specifies the time when the
   * commit was last modified, including file changes, description updates,
   * syncs or rebases.
   */
  readonly updateTime: number;

  /**
   * The commit's created timestamp (milliseconds since epoch).
   * This is set from the author timestamp and specifies the time when the
   * commit first became non-empty.
   */
  readonly createdTime: number;

  readonly hasConflict: boolean;

  /** True iff there are other commits in the repo with the same change id. */
  readonly hasDiverged: boolean;

  /**
   * True iff the commit is immutable (e.g. the root commit or an ancestor of
   * `immutable_heads()`).
   * https://docs.jj-vcs.dev/latest/config/#set-of-immutable-commits
   */
  readonly isImmutable: boolean;

  /** A human friendly identifier for the commit. */
  readonly displayId: string;

  /**
   * The first n characters of displayId that should be highlighted in the UI.
   * This is the minimum length of the displayId that uniquely identifies a
   * commit.
   */
  readonly highlightedDisplayIdLen: number;

  /**
   * The list of local and remote bookmarks pointing to this commit.
   * A tracked remote bookmark is included only if its target differs from the
   * local bookmark's target (matching `jj`'s `commit.bookmarks()` behavior).
   */
  readonly bookmarks: readonly Bookmark[];

  /**
   * The change offset of this commit. Set iff `hasDiverged` is true.
   * https://docs.jj-vcs.dev/latest/glossary/#change-offset
   */
  readonly changeOffset: number | undefined;

  /**
   * The ancestors of this commit up to and including public commit bases
   * including itself
   */
  readonly ancestors: ReadonlyHashSet<CommitId>;

  /** The descendants of this commit including itself. */
  readonly descendants: ReadonlyHashSet<CommitId>;

  /** The list of workspaces that have this commit as their working copy. */
  readonly workingCopies: readonly WorkingCopy[];
}

/** A mutable version of {@link Commit}. */
export type MutableCommit = {
  -readonly [K in keyof Commit]: Commit[K] extends ReadonlyHashSet<infer T>
    ? HashSet<T>
    : Commit[K];
};

/** The Repo state. */
export interface RepoState {
  /**
   * The operation the RepoState is based on. This can be an unpublished
   * (i.e. --no-integrate-operation) or published operation.
   */
  readonly opHead: OperationId;

  readonly commits: readonly Commit[];

  /**
   * The files that have unresolved conflicts in the working copy commit's tree.
   *
   * Unlike `Commit.files` (which only lists files modified relative to the
   * commit's parents), `conflictedFiles` includes all conflicted files at the
   * working copy commit, even if the conflict was inherited from a parent
   * commit or created by an automatic merge of multiple parents without
   * further edits in the working copy commit.
   */
  readonly conflictedFiles: readonly CommitFile[];
}

/** The state of the repo and the working copy. */
export interface RepoAndWorkingCopyState {
  readonly repoState: RepoState;
  /**
   * The most recent snapshot version of the workspace. If zero, the
   * workspace has not been initialized yet.
   */
  readonly snapshotNumber: number;
}

/** A single bookmark in the repository */
export interface Bookmark {
  /** The name of the bookmark. Does not include '@remote' for remote bookmarks. */
  readonly name: string;
  /** The remote name if this is a remote bookmark. */
  readonly remote?: string;
  /**
   * True for non-conflicted local bookmarks out of sync with a tracked remote,
   * matching jj's * symbol.
   */
  readonly needsUpload: boolean;
  readonly isConflicted: boolean;
}

export interface WorkingCopy {
  /**
   * The name of the workspace.
   * Equivalent to `.name()` in https://docs.jj-vcs.dev/latest/templates/#workspaceref-type
   */
  readonly jjWorkspaceId: string;

  /**
   * The absolute path to the workspace root.
   *
   * For JJ CLI implementation, it is usually set except for
   * the conditions mentioned in https://docs.jj-vcs.dev/latest/templates/#workspaceref-type
   */
  readonly workspaceRoot?: string;

  /**
   * The name to use when displaying to users.
   */
  readonly displayName: string;

  /**
   * True iff this workspace is the current workspace.
   * Equivalent to `.current_workspace()` in https://docs.jj-vcs.dev/latest/templates/#workspaceref-type
   */
  readonly currentWorkspace: boolean;
}

/** A single file in a commit. */
export interface CommitFile {
  readonly path: string;
  readonly modificationType: ModificationType;
  /** The metadata of a file. undefined iff modificationType is DELETED. */
  readonly mergedFileMetadata: Merge<FileMetadata | undefined>;

  /**
   * If set, the file was marked as moved/copied from the given path. This
   * path is relative to the workspace root.
   */
  readonly source?: string;
}

/** The type of modification of a file. */
export enum ModificationType {
  UNKNOWN = 'UNKNOWN',
  ADDED = 'ADDED',
  MODIFIED = 'MODIFIED',
  DELETED = 'DELETED',
  RENAMED = 'RENAMED',
  COPIED = 'COPIED',
  CONFLICTED = 'CONFLICTED',
}

/** Metadata about a file. */
export interface FileMetadata {
  /**
   * The FileId of the file. It can be undefined for newly updated
   * files that have not been snapshotted yet.
   */
  readonly fileId?: FileId;
}

/** The JJ API exposed to the UI layer. */
export interface Api {
  /** Event fired whenever authoritative or optimistic repository state updates. */
  readonly onStateChanged: vscode.Event<void>;

  /** Resolves once the initial repository state has been loaded. */
  waitUntilInitialized(): Promise<void>;

  /** Waits for initialization if needed and returns the latest RepoState. */
  getRepoState(): Promise<RepoState>;

  /**
   * Returns the latest repository and working-copy state (including any
   * buffered optimistic file changes), or `undefined` prior to initialization.
   */
  getRepoAndWorkingCopyState(): RepoAndWorkingCopyState | undefined;

  /** Forces an authoritative repository state refresh when supported. */
  refresh?(): Promise<void>;
  /**
   * Reads the contents of a file at the specified commit or at its combined
   * parents.
   *
   * @param commitId The commit ID to read from.
   * @param opId The operation ID that is able to reach `commitId`.
   * @param workspacePath The path to the file, relative to the workspace root.
   * @param options.showParent If true, reads the file at the version of
   *   `commitId`'s combined parents (for a merge commit with multiple parents,
   *   this is the automatic merge of all parents). If false, reads the file at
   *   `commitId`.
   * @returns The file contents as bytes, or `undefined` if the file does not
   *   exist at the requested revision.
   */
  readFileAtCommit(
    commitId: CommitId,
    opId: OperationId | undefined,
    workspacePath: string,
    options: {showParent: boolean},
  ): Promise<Uint8Array | undefined>;

  /**
   * Reads a file by its FileId.
   */
  readFileById(fileId: FileId, workspacePath: string): Promise<Uint8Array>;
}
