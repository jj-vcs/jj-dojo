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
import {Api, Commit} from '../../api/api';
import {logAndShowInternalError} from '../../logging/logging';
import {ResourceState} from '../working_copy/resource_state';
import * as copyFilePath from './copy_file_path';
import {catchError} from './hooks/catch_error';
import * as openDiff from './open_diff';
import * as openDiffs from './open_diffs';
import * as openFile from './open_file';
import * as openFileIn from './open_file_in';
import * as openMergeEditor from './open_merge_editor';
import {
  excludeParentInWorkingCopyDiffs,
  includeParentInWorkingCopyDiffs,
  toggleParentInWorkingCopyDiffs,
} from './toggle_parent_in_working_copy_diffs';
import {VscodeCommandCallback} from './types';

interface BaseCommand {
  command: string;
  cb: VscodeCommandCallback;
}

/** Optional hooks to customize shared command behavior. */
export interface BaseCommandOptions {
  /** Optional transform applied to workspace-relative paths before copying. */
  transformCopyFilePath?: (filePath: string) => string;
  /** Optional fallback used when `jj.mergeEditor` is `'auto'`. */
  isAutoMergeEditorEnabled?: () => boolean;
}

/**
 * Registers shared commands used in both upstream `jj-dojo` and Cider.
 */
export function registerBaseCommands(
  api: Api,
  getSelectedCommit: () => Commit | undefined,
  options?: BaseCommandOptions,
): vscode.Disposable[] {
  const commands: BaseCommand[] = [
    {
      command: 'jj.copyFilePath',
      cb: async (...args) => {
        await copyFilePath.run(args, options?.transformCopyFilePath);
      },
    },
    {
      command: 'jj.openDiffForCommit',
      cb: async (...args) => {
        await openDiff.diffCommitOrWorkingCopy(api, args);
      },
    },
    {
      command: 'jj.openDiffForWorkingCopy',
      cb: async (...args) => {
        await openDiff.diffWorkingCopy(api, args);
      },
    },
    {
      command: 'jj.openDiffsForWorkingCopy',
      cb: async () => {
        await openDiffs.run(api, getSelectedCommit, []);
      },
    },
    {
      command: 'jj.graph.openDiffs',
      cb: async (...args) => {
        await openDiffs.run(api, getSelectedCommit, args);
      },
    },
    {
      command: 'jj.openFile',
      cb: async (...args) => {
        await openFile.run(args);
      },
    },
    {
      command: 'jj.openFileIn',
      cb: async (...args) => {
        if (args.length < 1 || !(args[0] instanceof ResourceState)) {
          throw logAndShowInternalError(
            'jj.openFileIn must be called with a ResourceState argument.',
          );
        }
        await openFileIn.run(api, args[0], options?.isAutoMergeEditorEnabled);
      },
    },
    {
      command: 'jj.openMergeEditor',
      cb: async (...args) => {
        await openMergeEditor.run(api, args);
      },
    },
    {
      command: 'jj.includeParentInWorkingCopyDiffs',
      cb: includeParentInWorkingCopyDiffs,
    },
    {
      command: 'jj.excludeParentInWorkingCopyDiffs',
      cb: excludeParentInWorkingCopyDiffs,
    },
    {
      command: 'jj.toggleParentInWorkingCopyDiffs',
      cb: toggleParentInWorkingCopyDiffs,
    },
  ];

  return commands.map((command) =>
    vscode.commands.registerCommand(command.command, catchError(command.cb)),
  );
}
