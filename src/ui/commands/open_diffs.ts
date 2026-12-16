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
import {Api, Commit, RepoState} from '../../api/api';
import {logAndShowInternalError} from '../../logging/logging';
import {
  getEvolvedCommit,
  getWorkingCopyCommit,
} from '../../utils/commit_topology';
import {getWorkspaceUri} from '../../utils/workspace_uri';
import * as openDiff from './open_diff';
import {getCommit} from './utils';

/**
 * Shows a multi-file diff for all files in the given commit or Source Control
 * resource group (`changes`, `parent`, or `selected`).
 */
export async function run(
  api: Api,
  getSelectedCommit: () => Commit | undefined,
  args: unknown[],
): Promise<void> {
  const repoState = await api.getRepoState();
  const commits = repoState.commits;
  const opHead = repoState.opHead;
  const commit = resolveCommit(repoState, args[0], getSelectedCommit);

  let alsoIncludeFilesFromCommit: Commit | undefined;

  const config = vscode.workspace.getConfiguration('jj');
  let includeParent = config.get<boolean | string>(
    'includeParentInWorkingCopyDiffs',
    /* defaultValue= */ false,
  );
  if (includeParent === 'auto') {
    includeParent = commit.files.length === 0;
  }

  if (commit.active && commit.parentIds.length <= 1 && includeParent) {
    alsoIncludeFilesFromCommit = commits.find(
      (c) => c.isWorkingCopyParentCommit,
    );
  } else if (
    commit.isWorkingCopyParentCommit &&
    config.get<boolean>(
      'includeWorkingCopyInParentDiffs',
      /* defaultValue= */ true,
    )
  ) {
    const wcCommit = commits.find((c) => c.active);
    if (wcCommit === undefined) {
      throw logAndShowInternalError('No active commit to diff');
    }
    alsoIncludeFilesFromCommit = wcCommit;
  }

  const filesSet = new Set<string>();
  for (const file of commit.files) {
    filesSet.add(file.path);
  }
  if (alsoIncludeFilesFromCommit !== undefined) {
    for (const file of alsoIncludeFilesFromCommit.files) {
      filesSet.add(file.path);
    }
  }
  const files = [...filesSet];
  files.sort((file1, file2) => {
    return file1 < file2 ? -1 : 1;
  });

  const diffs = await Promise.all(
    files.map((file) =>
      openDiff.run(commits, commit, opHead, getWorkspaceUri(file)),
    ),
  );

  await openMultiDiffEditor(getLabel(commit), diffs);
}

/**
 * Opens a multi-diff editor for the given list of file diffs.
 */
export async function openMultiDiffEditor(
  title: string,
  diffs: ReadonlyArray<{left: vscode.Uri; right: vscode.Uri}>,
): Promise<void> {
  const emptyUri = vscode.Uri.from({
    scheme: 'jj-empty-file-system',
  });
  const uris = diffs.map(({left, right}) => [emptyUri, left, right]);
  await vscode.commands.executeCommand('vscode.changes', title, uris);
}

function resolveCommit(
  repoState: RepoState,
  arg: unknown,
  getSelectedCommit: () => Commit | undefined,
): Commit {
  if (
    typeof arg === 'object' &&
    arg !== null &&
    'id' in arg &&
    typeof arg.id === 'string' &&
    'resourceStates' in arg &&
    Array.isArray(arg.resourceStates)
  ) {
    switch (arg.id) {
      case 'changes':
        return getWorkingCopyCommit(repoState.commits);
      case 'parent': {
        const parentCommits = repoState.commits.filter(
          (c) => c.isWorkingCopyParentCommit,
        );
        if (parentCommits.length !== 1) {
          throw logAndShowInternalError(
            'No working copy parent commit to diff',
          );
        }
        return parentCommits[0];
      }
      case 'selected': {
        const selectedCommit = getEvolvedCommit(
          repoState.commits,
          getSelectedCommit(),
        );
        if (selectedCommit === undefined) {
          throw logAndShowInternalError('No selected commit to diff');
        }
        return selectedCommit;
      }
      default:
        throw logAndShowInternalError(
          `Unexpected resource group id: ${arg.id}`,
        );
    }
  }
  return getCommit(repoState, arg);
}

function getLabel(commit: Commit): string {
  if (commit.active) {
    return 'Working Copy';
  }
  return commit.displayId || commit.id.hex;
}
