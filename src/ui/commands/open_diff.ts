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
import {Api, Commit, OperationId} from '../../api/api';
import {logAndShowInternalError, logInfo} from '../../logging/logging';
import {getWorkspaceUri} from '../../utils/workspace_uri';
import {ResourceState} from '../working_copy/resource_state';

/**
 * Returns the URIs for diffing a file within the given commit. These URIs can
 * be fed to `vscode.diff` or `vscode.changes` for diffing.
 *
 * @param commits All commits in the repo.
 * @param commit The commit to open the diff for.
 * @param opHead The operation head associated with the commit.
 * @param uri The URI of the file to open the diff for.
 */
export async function run(
  commits: readonly Commit[],
  commit: Commit,
  opHead: OperationId,
  uri: vscode.Uri,
): Promise<{
  left: vscode.Uri;
  right: vscode.Uri;
  label: string;
}> {
  const path = uri.path;
  let left: vscode.Uri;
  let right: vscode.Uri;
  let diffLabel: string;

  const config = vscode.workspace.getConfiguration('jj');
  const sourcePath = getSourcePath(commit, path);

  if (commit.active) {
    let includeParent: boolean | string = config.get<boolean | string>(
      'includeParentInWorkingCopyDiffs',
      false,
    );
    if (includeParent === 'auto') {
      includeParent = commit.files.length === 0;
    }
    if (includeParent) {
      const parents = commits.filter((c) => c.isWorkingCopyParentCommit);
      if (parents.length !== 1 || parents[0].parentIds.length === 0) {
        // Can't include parent when there is no single visible parent with a
        // parent of its own (for example, a merge commit, root(), or an elided
        // parent). Fall back to just diffing the working copy.
        left = vscode.Uri.from({
          scheme: 'jj-working-copy-parent',
          path: sourcePath,
        });
      } else {
        left = vscode.Uri.from({
          scheme: 'jj-commits',
          path: getSourcePath(parents[0], sourcePath),
          query: `commitId=${parents[0].id.hex}&opId=${opHead.hex}&showParents`,
        });
      }
    } else {
      left = vscode.Uri.from({
        scheme: 'jj-working-copy-parent',
        path: sourcePath,
      });
    }
    ({right, diffLabel} = await getRightUriAndLabel(uri, left));
  } else {
    if (commit.parentIds.length === 0) {
      throw logAndShowInternalError(`Commit ${commit.id.hex} has no parent`);
    }
    left = vscode.Uri.from({
      scheme: 'jj-commits',
      path: sourcePath,
      query: `commitId=${commit.id.hex}&opId=${opHead.hex}&showParents`,
    });
    if (
      commit.isWorkingCopyParentCommit &&
      config.get<boolean>(
        'includeWorkingCopyInParentDiffs',
        /* defaultValue= */ true,
      )
    ) {
      ({right, diffLabel} = await getRightUriAndLabel(
        uri,
        left,
        commit.displayId,
      ));
    } else {
      right = vscode.Uri.from({
        scheme: 'jj-commits',
        path,
        query: `commitId=${commit.id.hex}&opId=${opHead.hex}`,
      });
      if (left.path !== uri.path) {
        diffLabel = `Branched from ${Utils.basename(left)}`;
      } else {
        diffLabel = commit.displayId;
      }
    }
  }
  const label = `${Utils.basename(right)} (${diffLabel})`;
  return {
    left,
    right,
    label,
  };
}

function getSourcePath(commit: Commit, path: string): string {
  const workspacePath = vscode.workspace.asRelativePath(path, false);
  const source = commit.files.find((f) => f.path === workspacePath)?.source;
  return source ? getWorkspaceUri(source).path : path;
}

async function getRightUriAndLabel(
  uri: vscode.Uri,
  left: vscode.Uri,
  parentDisplayId?: string,
) {
  let right: vscode.Uri;
  let diffLabel: string;
  const workingCopyLabel =
    parentDisplayId !== undefined
      ? `${parentDisplayId} ↔ Working Copy`
      : 'Working Copy';
  if (await isDeleted(uri)) {
    right = vscode.Uri.from({
      scheme: 'jj-empty-file-system',
      path: uri.path,
    });
    diffLabel = `Deleted in ${workingCopyLabel}`;
  } else {
    right = uri;
    if (left.path !== uri.path) {
      diffLabel = `Branched from ${Utils.basename(left)}`;
    } else {
      diffLabel = workingCopyLabel;
    }
  }
  return {right, diffLabel};
}

async function isDeleted(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
  } catch (error: unknown) {
    if (
      error instanceof vscode.FileSystemError &&
      error.code === 'FileNotFound'
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Diffs one or more files from commits or the working copy.
 *
 * Opens a single-file `vscode.diff` editor when given one unique
 * `ResourceState`, or a multi-file `vscode.changes` editor when given multiple
 * unique `ResourceState`s (for example when diffing a folder or multi-selected
 * files in the Source Control view).
 *
 * Returns silently if no arguments are provided or if any argument is
 * `undefined` (for example during a concurrent modified-files refresh).
 */
export async function diffCommitOrWorkingCopy(
  api: Api,
  args: unknown[],
): Promise<void> {
  if (args.length === 0) {
    logInfo('Returning from jj.diff due to empty arguments');
    return;
  }
  const uniqueResourceStatesMap = new Map<string, ResourceState>();
  for (const [index, arg] of args.entries()) {
    if (arg === undefined) {
      logInfo('Returning from jj.diff due to undefined argument');
      return;
    }
    if (!(arg instanceof ResourceState)) {
      throw logAndShowInternalError(
        `diffCommitOrWorkingCopy args[${index}] must be a ResourceState.`,
      );
    }
    const key = `${arg.commit.id.hex}:${arg.file.path}`;
    if (!uniqueResourceStatesMap.has(key)) {
      uniqueResourceStatesMap.set(key, arg);
    }
  }
  const uniqueResourceStates = [...uniqueResourceStatesMap.values()];
  const {commits, opHead} = await api.getRepoState();
  if (uniqueResourceStates.length === 1) {
    const resourceState = uniqueResourceStates[0];
    const {left, right, label} = await run(
      commits,
      resourceState.commit,
      opHead,
      resourceState.resourceUri,
    );
    await vscode.commands.executeCommand<void>(
      'vscode.diff',
      left,
      right,
      label,
      {preview: true},
    );
    return;
  }

  const sortedResourceStates = uniqueResourceStates.sort((a, b) => {
    if (a.file.path !== b.file.path) {
      return a.file.path < b.file.path ? -1 : 1;
    }
    if (a.commit.id.hex !== b.commit.id.hex) {
      return a.commit.id.hex < b.commit.id.hex ? -1 : 1;
    }
    return 0;
  });
  const emptyUri = vscode.Uri.from({
    scheme: 'jj-empty-file-system',
  });
  const uris = await Promise.all(
    sortedResourceStates.map(async (resourceState) => {
      const {left, right} = await run(
        commits,
        resourceState.commit,
        opHead,
        resourceState.resourceUri,
      );
      return [emptyUri, left, right];
    }),
  );
  await vscode.commands.executeCommand<void>(
    'vscode.changes',
    getMultiDiffTitle(sortedResourceStates),
    uris,
  );
}

function getMultiDiffTitle(resourceStates: readonly ResourceState[]): string {
  const firstCommit = resourceStates[0].commit;
  const allSameCommit = resourceStates.every(
    (resourceState) => resourceState.commit.id.hex === firstCommit.id.hex,
  );
  if (allSameCommit) {
    return firstCommit.active
      ? 'Working Copy'
      : firstCommit.displayId || firstCommit.id.hex;
  }
  // Multi-selecting resources across Source Control groups (for example,
  // Working Copy, Parent, and Selected Commit) passes ResourceStates from
  // different commits in one command invocation.
  return 'Multiple Commits';
}

/**
 * Diffs a given URI against the working copy parent (or parent's parent when
 * `jj.includeParentInWorkingCopyDiffs` is enabled).
 */
export async function diffWorkingCopy(
  api: Api,
  args: unknown[],
): Promise<void> {
  if (args.length !== 1) {
    throw logAndShowInternalError(
      'diffWorkingCopy must be called with exactly one argument.',
    );
  }
  if (!(args[0] instanceof vscode.Uri)) {
    throw logAndShowInternalError(
      'diffWorkingCopy args[0] must be a vscode.Uri.',
    );
  }
  const uri = args[0];
  const {commits, opHead} = await api.getRepoState();
  const commit = commits.find((c) => c.active);
  if (commit === undefined) {
    throw logAndShowInternalError('Did not find an active commit');
  }
  const {left, right, label} = await run(commits, commit, opHead, uri);
  await vscode.commands.executeCommand<void>(
    'vscode.diff',
    left,
    right,
    label,
    {preview: true},
  );
}
