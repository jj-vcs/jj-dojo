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
import {Api, CommitFile, FileMetadata} from '../../api/api';
import {
  logAndShowInfo,
  logAndShowInternalError,
  logAndShowUserError,
} from '../../logging/logging';
import {ResourceState} from '../working_copy/resource_state';

/**
 * Command for opening the merge editor for a conflicted file.
 *
 * Uses the provided `ResourceState` or `vscode.Uri` when invoked from the
 * Source Control view or another command, or falls back to the active editor
 * tab when invoked from the Command Palette.
 */
export async function run(api: Api, args: unknown[]): Promise<void> {
  let uri: vscode.Uri;

  if (args.length === 1) {
    if (args[0] instanceof ResourceState) {
      uri = args[0].resourceUri;
    } else if (args[0] instanceof vscode.Uri) {
      uri = args[0];
    } else {
      throw logAndShowInternalError(
        `Expected ResourceState or vscode.Uri as first argument, got: ${JSON.stringify(args[0])}`,
      );
    }
  } else if (args.length === 0) {
    const activeTab = vscode.window.tabGroups.activeTabGroup.activeTab;
    if (activeTab?.input instanceof vscode.TabInputText) {
      uri = activeTab.input.uri;
    } else {
      throw logAndShowUserError(
        'Unable to find uri for merge editor. Please make sure your active tab has a file open.',
      );
    }
  } else {
    throw logAndShowUserError(
      'Merge editor only supports opening one conflicted file at a time.',
    );
  }

  const workspacePath = vscode.workspace.asRelativePath(uri, false);

  const repoState = await api.getRepoState();
  const conflictedFile = repoState.conflictedFiles.find(
    (file) => file.path === workspacePath,
  );
  if (conflictedFile === undefined) {
    throw logAndShowUserError(
      `File at path ${workspacePath} doesn't have a merge conflict.`,
    );
  }
  if (conflictedFile.mergedFileMetadata.adds.length !== 2) {
    logAndShowInfo(
      'Merge editor is not supported for conflicts with more than 2 sides.',
    );
    return;
  }

  if (
    conflictedFile.mergedFileMetadata.adds.some(
      (fileMetadata) => fileMetadata === undefined,
    )
  ) {
    await showModifyDeleteConflictDialog(
      api,
      uri,
      workspacePath,
      conflictedFile,
    );
    return;
  }

  const base = getUri(uri, conflictedFile.mergedFileMetadata.removes[0]);
  const incoming = getUri(uri, conflictedFile.mergedFileMetadata.adds[1]);
  const current = getUri(uri, conflictedFile.mergedFileMetadata.adds[0]);
  const options = {
    base,
    input1: {
      uri: incoming,
      title: 'Incoming',
    },
    input2: {
      uri: current,
      title: 'Current',
    },
    output: uri,
  };

  await vscode.commands.executeCommand<void>('_open.mergeEditor', options);
}

/**
 * Shows a dialog to the user to keep or delete a file that has a merge
 * conflict where one side deletes the file.
 */
async function showModifyDeleteConflictDialog(
  api: Api,
  uri: vscode.Uri,
  workspacePath: string,
  modifiedFile: CommitFile,
): Promise<void> {
  const keepOption = 'Keep';
  const deleteOption = 'Delete';

  const choice = await vscode.window.showWarningMessage(
    'File was deleted',
    {
      modal: true,
      detail: `One side of this merge conflict deletes the file at path: ${workspacePath}\n\n Do you want to keep the file or delete it?`,
    },
    deleteOption,
    keepOption,
  );

  switch (choice) {
    case keepOption: {
      const fileToKeep = modifiedFile.mergedFileMetadata.adds.find(
        (node): node is FileMetadata => node !== undefined,
      );
      if (fileToKeep?.fileId === undefined) {
        throw logAndShowInternalError(
          'fileMetadata with fileId must be set when modificationType is not DELETED',
        );
      }
      const content = await api.readFileById(fileToKeep.fileId, workspacePath);
      await vscode.workspace.fs.writeFile(uri, content);
      return;
    }
    case deleteOption:
      await vscode.workspace.fs.delete(uri);
      return;
    default:
      return;
  }
}

/**
 * Returns a URI for the given path and file metadata.
 *
 * If `fileMetadata.fileId` is provided, returns a `jj-file-id://` URI with the
 * `fileId` query parameter. Otherwise returns a `jj-empty-file-system://` URI.
 */
function getUri(uri: vscode.Uri, fileMetadata?: FileMetadata): vscode.Uri {
  return fileMetadata?.fileId
    ? vscode.Uri.from({
        scheme: 'jj-file-id',
        path: uri.path,
        query: `fileId=${fileMetadata.fileId}`,
      })
    : vscode.Uri.from({scheme: 'jj-empty-file-system', path: '/'});
}
