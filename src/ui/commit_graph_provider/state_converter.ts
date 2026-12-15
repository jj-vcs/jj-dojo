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

/**
 * @fileoverview Converts the jj extension's internal state into data structures
 * that the commit graph component expects.
 */

import * as vscode from 'vscode';
import {Commit, CommitId, RepoState} from '../../api/api';
import {HashMap} from '../../utils/hashmap';
import {HashSet} from '../../utils/hashset';
import {
  Callout,
  CalloutType,
  Commit as CommitGraphCommit,
  CommitGraphOptions,
  CommitGraphState,
  CommitMetadataTextStyle,
  IconButton,
  RenderMode,
  SplitChip,
  TopBarButton,
  VSCodeCommand,
} from '../commit_graph/api/types';
import {childrenOrderComparator} from './children_order_comparator';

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

/**
 * Base class that converts the jj extension's internal state into data
 * structures that the commit graph component expects.
 */
export class StateConverter {
  /**
   * Optional event fired when external state owned by a subclass changes and
   * the commit graph should re-render.
   */
  readonly onDidChange?: vscode.Event<void>;

  /**
   * Creates the commit graph state from the jj extension's internal state.
   */
  createCommitGraphState(
    repoState: RepoState,
    multiSelected: HashSet<CommitId>,
  ): CommitGraphState {
    return {
      callouts: this.getCallouts(repoState),
      commits: this.createCommitGraphCommits(repoState, multiSelected),
      topBarButtons: this.getTopBarButtons(repoState, multiSelected),
      options: this.getOptions(),
    };
  }

  private createCommitGraphCommits(
    repoState: RepoState,
    multiSelected: HashSet<CommitId>,
  ): CommitGraphCommit[] {
    const commitsMap = new HashMap<CommitId, Commit>();
    for (const commit of repoState.commits) {
      commitsMap.set(commit.id, commit);
    }

    const canonicalCommits = [...commitsMap.values()];
    const childrenMap = new HashMap<CommitId, ChildEdge[]>();
    const seenChildIds = new HashMap<CommitId, Set<string>>();
    const commitsWithVisibleParent = new Set<string>();
    for (const commit of canonicalCommits) {
      const children = childrenMap.putIfAbsent(commit.id, []);
      const seen = seenChildIds.putIfAbsent(commit.id, new Set<string>());
      for (const childId of commit.childIds) {
        const child = commitsMap.get(childId);
        if (child === undefined || seen.has(child.id.hex)) {
          // A submitted commit might have a submitted child that is not in the
          // list of commits. Those should be ignored.
          continue;
        }
        seen.add(child.id.hex);
        children.push({commit: child, graphHash: child.id.hex});
        commitsWithVisibleParent.add(child.id.hex);
      }
    }

    const elidedCommits: CommitGraphCommit[] = [];
    for (const commit of canonicalCommits) {
      for (const elidedParentId of commit.elidedParentIds) {
        const elidedParentChildren = childrenMap.get(elidedParentId);
        const seen = seenChildIds.get(elidedParentId);
        if (
          elidedParentChildren === undefined ||
          seen === undefined ||
          seen.has(commit.id.hex)
        ) {
          continue;
        }
        seen.add(commit.id.hex);
        const bridgeHash = `${ELIDED_HASH_PREFIX}${elidedParentId.hex}:${commit.id.hex}`;
        elidedParentChildren.push({commit, graphHash: bridgeHash});
        commitsWithVisibleParent.add(commit.id.hex);
        elidedCommits.push(
          createElidedGraphCommit(
            bridgeHash,
            [commit.id.hex],
            ELIDED_REVISIONS_LABEL,
          ),
        );
      }
    }

    // Commits with no visible parent share a single bottom `~` node, while
    // commits that also have a visible direct or elided parent get a per-commit
    // `~` stub so they do not pull the shared bottom node into a redundant edge
    // that shifts the primary spine off column 0.
    const sharedTerminalChildren: Commit[] = [];
    const perCommitTerminalChildren: Commit[] = [];
    for (const commit of canonicalCommits) {
      if (!commit.hasElidedParent) {
        continue;
      }
      if (commitsWithVisibleParent.has(commit.id.hex)) {
        perCommitTerminalChildren.push(commit);
      } else {
        sharedTerminalChildren.push(commit);
      }
    }
    sharedTerminalChildren.sort(childrenOrderComparator);
    if (sharedTerminalChildren.length > 0) {
      elidedCommits.push(
        createElidedGraphCommit(
          TERMINAL_ELIDED_HASH,
          sharedTerminalChildren.map((child) => child.id.hex),
          '',
        ),
      );
    }
    perCommitTerminalChildren.sort(childrenOrderComparator);
    for (const commit of perCommitTerminalChildren) {
      elidedCommits.push(
        createElidedGraphCommit(
          `${TERMINAL_ELIDED_HASH}:${commit.id.hex}`,
          [commit.id.hex],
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
      const vscodeContext = this.getVscodeContext(
        commitsMap,
        repoState.commits,
        commit,
      );
      commitGraphCommits.push({
        hash: commitId.hex,
        childrenHashes: sortedChildren.map((child) => child.graphHash),
        shortDescription: commit.descriptionTitle,
        fullDescription: commit.tooltip ?? commit.description,
        isImmutable: commit.isImmutable,
        active: commit.active,
        isEmpty: commit.files.length === 0,
        hasConflict: commit.hasConflict,
        hasDiverged: commit.hasDiverged,
        chips: this.createChipsForCommit(commit, vscodeContext),
        displayId: commit.displayId,
        highlightedDisplayIdLen: commit.highlightedDisplayIdLen,
        updateTime: commit.updateTime,
        isMultiSelected: multiSelected.has(commitId),
        iconButtons: this.getIconButtons(commit, vscodeContext),
        dblClick: this.getDblClick(commit, vscodeContext),
        vscodeContext,
      });
    }
    commitGraphCommits.push(...elidedCommits);
    return commitGraphCommits;
  }

  protected getOptions(): CommitGraphOptions {
    const jjConfig = vscode.workspace.getConfiguration('jj');
    return {
      showChangeId: jjConfig.get<boolean>(
        'graph.showChangeId',
        /* defaultValue= */ true,
      ),
      commitMetadataTextStyle:
        jjConfig.get<
          | 'show (empty) and (no description set)'
          | 'show (empty) and (has changes)'
        >(
          'graph.commitMetadataTextStyle',
          'show (empty) and (no description set)',
        ) === 'show (empty) and (has changes)'
          ? CommitMetadataTextStyle.SHOW_EMPTY_AND_HAS_CHANGES
          : CommitMetadataTextStyle.SHOW_EMPTY_AND_NO_DESCRIPTION_SET,
      alwaysShowActions:
        jjConfig.get<'yes' | 'no' | 'inherit'>(
          'graph.alwaysShowActions',
          /* defaultValue= */ 'inherit',
        ) === 'yes',
      renderMode: getRenderMode(jjConfig),
    };
  }

  protected getCallouts(repoState: RepoState): Callout[] {
    const conflictedBookmarkCallout =
      this.getConflictedBookmarkCallout(repoState);
    return conflictedBookmarkCallout ? [conflictedBookmarkCallout] : [];
  }

  protected getConflictedBookmarkCallout(
    repoState: RepoState,
  ): Callout | undefined {
    const conflictedBookmarks = new Set<string>();

    for (const commit of repoState.commits) {
      for (const bookmark of commit.bookmarks) {
        if (bookmark.isConflicted) {
          conflictedBookmarks.add(bookmark.name);
        }
      }
    }

    if (conflictedBookmarks.size === 0) {
      return undefined;
    }
    let message: string;
    if (conflictedBookmarks.size === 1) {
      const [conflictedBookmark] = conflictedBookmarks;
      message = `The following bookmark is conflicted: <b> ${escapeHtml(conflictedBookmark)} </b> <br><br>`;
    } else {
      message = `The following bookmarks are conflicted: <ul> ${Array.from(
        conflictedBookmarks,
      )
        .map((name) => `<li> <b> ${escapeHtml(name)} </b> </li>`)
        .join('')} </ul>`;
    }
    return {
      type: CalloutType.ERROR,
      message: `${message} Currently this can only be resolved through the command line. You likely want to run the following command to resolve the bookmark conflict: <div> <b> jj bookmark move &lt;bookmark_name&gt; --to &lt;rev&gt; </b> </div>`,
    };
  }

  protected getTopBarButtons(
    _repoState: RepoState,
    _multiSelected: HashSet<CommitId>,
  ): TopBarButton[] {
    return [];
  }

  protected getVscodeContext(
    _commitsMap: HashMap<CommitId, Commit>,
    _commits: readonly Commit[],
    _commit: Commit,
  ): {[key: string]: unknown} {
    return {};
  }

  protected createChipsForCommit(
    _commit: Commit,
    _vscodeContext: {[key: string]: unknown},
  ): SplitChip[] {
    return [];
  }

  protected getIconButtons(
    _commit: Commit,
    _vscodeContext: {[key: string]: unknown},
  ): IconButton[] | undefined {
    return undefined;
  }

  // TODO: Move jj.new / jj.edit double-click logic upstream once those commands
  // work in jj-dojo.
  protected getDblClick(
    _commit: Commit,
    _vscodeContext: {[key: string]: unknown},
  ): VSCodeCommand | undefined {
    return undefined;
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getRenderMode(jjConfig: vscode.WorkspaceConfiguration): RenderMode {
  const renderMode = jjConfig.get<'one line' | 'two lines' | 'auto'>(
    'graph.renderMode',
    /* defaultValue= */ 'one line',
  );
  switch (renderMode) {
    case 'two lines':
      return RenderMode.TWO_LINE;
    case 'auto':
      return RenderMode.AUTO;
    case 'one line':
    default:
      return RenderMode.ONE_LINE;
  }
}
