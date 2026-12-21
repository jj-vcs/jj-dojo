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
import {ModificationType, RepoState} from '../../api/api';
import {checkExhaustive} from '../../utils/check';
import {getWorkingCopyCommit} from '../../utils/commit_topology';
import {dispose} from '../../utils/dispose';
import {getWorkspaceUri} from '../../utils/workspace_uri';

/** File decoration provider for showing jj file modification states. */
export class FileDecorationProvider
  implements vscode.FileDecorationProvider, vscode.Disposable
{
  private readonly disposables: vscode.Disposable[] = [];

  private readonly onDidChangeFileDecorationsEmitter = new vscode.EventEmitter<
    undefined | vscode.Uri | vscode.Uri[]
  >();
  readonly onDidChangeFileDecorations =
    this.onDidChangeFileDecorationsEmitter.event;

  private decorations = new Map<string, vscode.FileDecoration>();

  constructor() {
    this.disposables.push(this.onDidChangeFileDecorationsEmitter);
  }

  update(repoState: RepoState): void {
    const previousDecorations = this.decorations;
    const wcCommit = getWorkingCopyCommit(repoState.commits);
    this.decorations = new Map<string, vscode.FileDecoration>();

    for (const file of wcCommit.files) {
      this.setDecoration(
        file.path,
        toWorkingCopyFileDecoration(file.modificationType),
      );
    }
    // Also add conflicted files, even if they are not modified in the working
    // copy commit.
    for (const file of repoState.conflictedFiles) {
      this.setDecoration(
        file.path,
        toWorkingCopyFileDecoration(ModificationType.CONFLICTED),
      );
    }

    if (wcCommit.parentIds.length === 1) {
      const parentCommit = repoState.commits.find(
        (commit) => commit.id.hex === wcCommit.parentIds[0].hex,
      );
      if (parentCommit !== undefined && !parentCommit.isImmutable) {
        for (const file of parentCommit.files) {
          // The working copy commit file decoration takes precedence.
          if (this.decorations.has(file.path)) {
            continue;
          }
          this.setDecoration(
            file.path,
            toWorkingCopyParentFileDecoration(file.modificationType),
          );
        }
      }
    }

    const uris: vscode.Uri[] = [];
    for (const file of this.decorations.keys()) {
      uris.push(getWorkspaceUri(file));
    }
    for (const path of previousDecorations.keys()) {
      if (!this.decorations.has(path)) {
        uris.push(getWorkspaceUri(path));
      }
    }
    this.onDidChangeFileDecorationsEmitter.fire(uris);
  }

  private setDecoration(
    path: string,
    decoration: vscode.FileDecoration | undefined,
  ): void {
    if (decoration !== undefined) {
      this.decorations.set(path, decoration);
    }
  }

  provideFileDecoration(
    uri: vscode.Uri,
    _token?: vscode.CancellationToken,
  ): vscode.ProviderResult<vscode.FileDecoration> {
    if (uri.scheme !== 'file') {
      return undefined;
    }
    const workspacePath = vscode.workspace.asRelativePath(uri, false);
    return this.decorations.get(workspacePath);
  }

  dispose(): void {
    dispose(this.disposables);
  }
}

function toWorkingCopyFileDecoration(
  modificationType: ModificationType | undefined,
): vscode.FileDecoration | undefined {
  if (modificationType === undefined) {
    return undefined;
  }
  switch (modificationType) {
    // TODO: Handle RENAMED and COPIED properly instead of treating them like ADDED.
    case ModificationType.RENAMED:
    case ModificationType.COPIED:
    case ModificationType.ADDED:
      return {
        badge: 'A',
        tooltip: 'Added',
        color: new vscode.ThemeColor('jjDecoration.added'),
        propagate: true,
      };
    case ModificationType.MODIFIED:
      return {
        badge: 'M',
        tooltip: 'Modified',
        color: new vscode.ThemeColor('jjDecoration.modified'),
        propagate: true,
      };
    case ModificationType.DELETED:
      return {
        badge: 'D',
        tooltip: 'Deleted',
        color: new vscode.ThemeColor('jjDecoration.deleted'),
        propagate: true,
      };
    case ModificationType.CONFLICTED:
      return {
        badge: 'C',
        tooltip: 'Conflicted',
        color: new vscode.ThemeColor('jjDecoration.conflicted'),
        propagate: true,
      };
    case ModificationType.UNKNOWN:
      return undefined;
    default:
      checkExhaustive(modificationType);
  }
}

function toWorkingCopyParentFileDecoration(
  modificationType: ModificationType | undefined,
): vscode.FileDecoration | undefined {
  if (modificationType === undefined) {
    return undefined;
  }
  switch (modificationType) {
    // TODO: Handle RENAMED and COPIED properly instead of treating them like ADDED.
    case ModificationType.RENAMED:
    case ModificationType.COPIED:
    case ModificationType.ADDED:
      return {
        badge: 'Ⓐ',
        tooltip: 'Added in parent commit',
        color: new vscode.ThemeColor('jjDecoration.added'),
        propagate: true,
      };
    case ModificationType.MODIFIED:
      return {
        badge: 'Ⓜ',
        tooltip: 'Changed in parent commit',
        color: new vscode.ThemeColor('jjDecoration.modified'),
        propagate: true,
      };
    case ModificationType.DELETED:
      return {
        badge: 'Ⓓ',
        tooltip: 'Deleted in parent commit',
        color: new vscode.ThemeColor('jjDecoration.deleted'),
        propagate: true,
      };
    case ModificationType.CONFLICTED:
      return {
        badge: 'Ⓒ',
        tooltip: 'Conflicted in parent commit',
        color: new vscode.ThemeColor('jjDecoration.conflicted'),
        propagate: true,
      };
    case ModificationType.UNKNOWN:
      return undefined;
    default:
      checkExhaustive(modificationType);
  }
}
