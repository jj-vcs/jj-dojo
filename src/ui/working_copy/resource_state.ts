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
import {Commit, CommitFile} from '../../api/api';
import {getWorkspaceUri} from '../../utils/workspace_uri';

/** Context value for a resource state. */
export enum ResourceStateContext {
  TWO_SIDED_CONFLICT = 'twoSidedConflict',
}

/** Resource state for a file in the working copy. */
export class ResourceState implements vscode.SourceControlResourceState {
  command: vscode.Command = {
    command: 'jj.openFileIn',
    title: 'Open file in or Editor or Diff mode.',
    arguments: [this],
  };

  get resourceUri(): vscode.Uri {
    return getWorkspaceUri(this.file.path);
  }

  constructor(
    readonly file: CommitFile,
    readonly commit: Commit,
    /**
     * This is equivalent to vscode.SourceControlResourceState.contextValue.
     * It is used to provide additional context for the resource state.
     * For example, this is used to distinguish between two-sided conflicts.
     */
    readonly contextValue?: ResourceStateContext,
  ) {}
}
