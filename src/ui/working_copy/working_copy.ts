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
import {Commit, OperationId, RepoState} from '../../api/api';
import {
  getEvolvedCommit,
  getWorkingCopyCommit,
} from '../../utils/commit_topology';
import {dispose} from '../../utils/dispose';
import {ResourceState, ResourceStateContext} from './resource_state';

const CHANGES_IN_WORKING_COPY_LABEL = 'Changes in Working Copy';
const CHANGES_IN_PARENT_LABEL = 'Changes in Parent';

/** SourceControl view based working copy renderer. */
export class WorkingCopy implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];

  readonly conflictsGroup: vscode.SourceControlResourceGroup;

  readonly changesGroup: vscode.SourceControlResourceGroup;
  private wcCommit?: Commit;
  // The opHead on which `wcCommit` is based.
  private opHead?: OperationId;

  readonly parentGroup: vscode.SourceControlResourceGroup;
  private wcParentCommits: Commit[] = [];

  readonly selectedGroup: vscode.SourceControlResourceGroup;
  private selectedCommit?: Commit;

  constructor(
    private readonly sourceControl: vscode.SourceControl,
    readonly onSelectedCommitChanged: vscode.Event<Commit | undefined>,
  ) {
    this.conflictsGroup = this.sourceControl.createResourceGroup(
      'conflicts',
      'Conflicts in Working Copy',
    );
    this.changesGroup = this.sourceControl.createResourceGroup(
      'changes',
      CHANGES_IN_WORKING_COPY_LABEL,
    );
    this.parentGroup = this.sourceControl.createResourceGroup(
      'parent',
      CHANGES_IN_PARENT_LABEL,
    );
    this.selectedGroup = this.sourceControl.createResourceGroup(
      'selected',
      'Changes in Selected Commit',
    );
    this.sourceControl.inputBox.enabled = false;
    this.sourceControl.inputBox.visible = false;
    this.sourceControl.quickDiffProvider = this;

    this.conflictsGroup.hideWhenEmpty = true;
    this.changesGroup.hideWhenEmpty = false;
    this.parentGroup.hideWhenEmpty = true;
    this.selectedGroup.hideWhenEmpty = true;

    this.disposables.push(
      onSelectedCommitChanged((commit) => {
        this.onSelectedCommitChangedCallback(commit);
      }),
    );
    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('jj.graph.showChangeId')) {
          this.updateChangesGroupLabel();
          this.updateParentGroupLabel();
          this.onSelectedCommitChangedCallback(this.selectedCommit);
        }
      }),
    );
  }

  provideOriginalResource(uri: vscode.Uri): vscode.Uri | undefined {
    const path = uri.path;
    let includeParent: boolean | string = vscode.workspace
      .getConfiguration('jj')
      .get<boolean | string>('includeParentInWorkingCopyDiffs', false);
    if (includeParent === 'auto') {
      includeParent = this.wcCommit?.files.length === 0;
    }
    if (
      includeParent &&
      this.wcParentCommits.length === 1 &&
      this.opHead !== undefined
    ) {
      return vscode.Uri.from({
        scheme: 'jj-commits',
        path,
        query: `commitId=${this.wcParentCommits[0].id.hex}&opId=${this.opHead.hex}&showParents`,
      });
    }
    return vscode.Uri.from({
      scheme: 'jj-working-copy-parent',
      path,
    });
  }

  dispose() {
    dispose(this.disposables);
  }

  getSelectedCommit(): Commit | undefined {
    return this.selectedCommit;
  }

  private onSelectedCommitChangedCallback(commit: Commit | undefined) {
    this.selectedCommit = commit;
    if (commit === undefined) {
      this.selectedGroup.resourceStates = [];
      this.selectedGroup.hideWhenEmpty = true;
      return;
    }
    this.selectedGroup.hideWhenEmpty = false;

    let label =
      'Changes in ' + (showChangeId() ? commit.displayId : 'Selected Commit');
    if (commit.bookmarks.length > 0) {
      label += ' (' + commit.bookmarks.map((b) => b.name).join(', ') + ')';
    }
    this.selectedGroup.label = label;

    this.selectedGroup.resourceStates = commit.files.map(
      (file) => new ResourceState(file, commit),
    );
  }

  async update(repoState: RepoState): Promise<void> {
    this.opHead = repoState.opHead;

    // Update changes in the working copy.
    const wcCommit = getWorkingCopyCommit(repoState.commits);
    this.wcCommit = wcCommit;
    this.updateChangesGroupLabel();
    this.updateConflictsGroup(repoState, wcCommit);

    this.changesGroup.resourceStates = wcCommit.files.map(
      (file) => new ResourceState(file, wcCommit),
    );
    this.sourceControl.count = wcCommit.files.length;

    this.updateParentGroup(repoState.commits);

    const selectedCommit = getEvolvedCommit(
      repoState.commits,
      this.selectedCommit,
    );
    this.onSelectedCommitChangedCallback(selectedCommit);
  }

  private getEditableParentCommit(): Commit | undefined {
    return this.wcParentCommits.length === 1 &&
      !this.wcParentCommits[0].isImmutable
      ? this.wcParentCommits[0]
      : undefined;
  }

  private updateChangesGroupLabel() {
    this.changesGroup.label = formatGroupLabel(
      CHANGES_IN_WORKING_COPY_LABEL,
      this.wcCommit,
    );
  }

  private updateParentGroupLabel() {
    this.parentGroup.label = formatGroupLabel(
      CHANGES_IN_PARENT_LABEL,
      this.getEditableParentCommit(),
    );
  }

  private updateParentGroup(commits: readonly Commit[]) {
    this.wcParentCommits = commits.filter(
      (commit) => commit.isWorkingCopyParentCommit,
    );
    const editableParent = this.getEditableParentCommit();
    if (editableParent !== undefined) {
      this.parentGroup.resourceStates = editableParent.files.map(
        (file) => new ResourceState(file, editableParent),
      );
      // jj allows empty commits, so the changes group should be displayed even if
      // it's empty.
      this.parentGroup.hideWhenEmpty = false;
    } else {
      this.parentGroup.resourceStates = [];
      this.parentGroup.hideWhenEmpty = true;
    }
    this.updateParentGroupLabel();
  }

  private updateConflictsGroup(repoState: RepoState, wcCommit: Commit) {
    this.conflictsGroup.resourceStates = repoState.conflictedFiles.map(
      (file) => {
        const contextValue =
          file.mergedFileMetadata.adds.length === 2
            ? ResourceStateContext.TWO_SIDED_CONFLICT
            : undefined;
        return new ResourceState(file, wcCommit, contextValue);
      },
    );
  }
}

function formatGroupLabel(
  baseLabel: string,
  commit: Commit | undefined,
): string {
  return showChangeId() && commit?.displayId
    ? `${baseLabel} (${commit.displayId})`
    : baseLabel;
}

function showChangeId(): boolean {
  return vscode.workspace
    .getConfiguration('jj')
    .get<boolean>('graph.showChangeId', true);
}
