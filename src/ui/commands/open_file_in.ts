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
import {Utils} from 'vscode-uri';
import {Api} from '../../api/api';
import {JjError} from '../../error/error';
import {logAndShowUserError, logError} from '../../logging/logging';
import {ResourceState} from '../working_copy/resource_state';

/** Command runner for `jj.openFileIn`. */
export async function run(
  api: Api,
  resourceState: ResourceState,
  isAutoMergeEditorEnabled: () => boolean = defaultIsAutoMergeEditorEnabled,
): Promise<void> {
  const uri = resourceState.resourceUri;
  if (await isSymbolicLink(uri)) {
    const filename = Utils.basename(uri);
    logAndShowUserError(`Unable to open ${filename}: file is a symbolic link`);
    return;
  }

  const openInDiffEditor =
    vscode.workspace
      .getConfiguration('jj')
      .get<'codeEditor' | 'diffEditor'>('openFileIn', 'codeEditor') ===
    'diffEditor';

  try {
    if (
      resourceState.file.mergedFileMetadata.adds.length === 2 &&
      isMergeEditorEnabled(isAutoMergeEditorEnabled) &&
      // Make sure the file is still conflicted at the working copy.
      (await api.getRepoState()).conflictedFiles.find(
        (file) => file.path === resourceState.file.path,
      )?.mergedFileMetadata.adds.length === 2
    ) {
      await vscode.commands.executeCommand<void>('jj.openMergeEditor', uri);
      return;
    }
    if (openInDiffEditor) {
      if (resourceState.commit.active) {
        await vscode.commands.executeCommand('jj.openDiffForWorkingCopy', uri);
      } else {
        await vscode.commands.executeCommand(
          'jj.openDiffForCommit',
          resourceState,
        );
      }
      return;
    }
    await vscode.commands.executeCommand<void>('vscode.open', uri);
  } catch (error: unknown) {
    // Don't pop an error to the user.
    logError(
      JjError.from(error).addPrefix(`Opening file failed ${uri.fsPath}`),
    );
  }
}

/**
 * Default fallback used when `jj.mergeEditor` is `'auto'`.
 */
export function defaultIsAutoMergeEditorEnabled(): boolean {
  return vscode.workspace
    .getConfiguration('git')
    .get<boolean>('mergeEditor', false);
}

/**
 * Returns whether clicking a two-sided conflicted file should open the 3-way
 * merge editor.
 */
function isMergeEditorEnabled(
  isAutoMergeEditorEnabled: () => boolean,
): boolean {
  const mergeEditor = vscode.workspace
    .getConfiguration('jj')
    .get<boolean | 'auto'>('mergeEditor', 'auto');
  if (mergeEditor === 'auto') {
    return isAutoMergeEditorEnabled();
  }
  return mergeEditor === true;
}

async function isSymbolicLink(resource: vscode.Uri): Promise<boolean> {
  // If the file is actually a symbolic link, we'll trigger an odd error
  // if we let VS Code try to open things.
  try {
    const stat = await vscode.workspace.fs.stat(resource);
    if (stat.type & vscode.FileType.SymbolicLink) {
      return true;
    }
  } catch {
    // This is unexpected, just eat the error. If VS Code is unable to find
    // the file as well it will show an error for us.
  }
  return false;
}
