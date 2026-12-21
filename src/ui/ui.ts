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
import {Api, Commit} from '../api/api';
import {logError} from '../logging/logging';
import {dispose} from '../utils/dispose';
import {getWorkspaceUri} from '../utils/workspace_uri';
import {defaultIsAutoMergeEditorEnabled} from './commands/open_file_in';
import {registerBaseCommands} from './commands/registry';
import {CommitGraphViewProvider} from './commit_graph_provider/commit_graph_provider';
import {ExtensionShapeImpl} from './commit_graph_provider/extension_shape_impl';
import {StateConverter} from './commit_graph_provider/state_converter';
import {removeFocusModeConfigCache} from './config/focus_mode_config';
import {FileDecorationProvider} from './file_decoration/file_decoration_provider';
import {CommitIdFileSystemProvider} from './file_system_providers/commit_id_file_system_provider';
import {EmptyFileSystemProvider} from './file_system_providers/empty_file_system_provider';
import {FileIdFileSystemProvider} from './file_system_providers/file_id_file_system_provider';
import {WorkingCopyParentFileSystemProvider} from './file_system_providers/working_copy_parent_file_system_provider';
import {activateMergeConflict} from './merge_conflict/activate';
import {WorkingCopy} from './working_copy/working_copy';

/** The JJ UI elements shared between external and internal. */
export class JjUiBase implements vscode.Disposable {
  protected readonly disposables: vscode.Disposable[] = [];
  protected readonly sourceControl: vscode.SourceControl;
  protected readonly workingCopy: WorkingCopy;
  protected readonly fileDecorationProvider = new FileDecorationProvider();
  private isDisposed = false;

  constructor(
    protected readonly api: Api,
    onSelectedCommitChanged: vscode.Event<Commit | undefined>,
  ) {
    this.disposables.push(activateMergeConflict());

    const options = {
      isCaseSensitive: true,
      isReadonly: true,
    };
    const commitIdFsProvider = new CommitIdFileSystemProvider(this.api);
    const emptyFsProvider = new EmptyFileSystemProvider();
    const fileIdFsProvider = new FileIdFileSystemProvider(this.api);
    const wcParentFsProvider = new WorkingCopyParentFileSystemProvider(
      this.api,
    );
    this.sourceControl = vscode.scm.createSourceControl(
      'jj',
      'JJ',
      vscode.workspace.workspaceFolders?.[0]?.uri,
    );
    this.workingCopy = new WorkingCopy(
      this.sourceControl,
      onSelectedCommitChanged,
    );
    this.disposables.push(
      commitIdFsProvider,
      emptyFsProvider,
      fileIdFsProvider,
      wcParentFsProvider,
      this.sourceControl,
      this.workingCopy,
      this.fileDecorationProvider,
      this.api.onStateChanged(() => {
        void this.updateWorkingCopy();
      }),
      vscode.window.registerFileDecorationProvider(this.fileDecorationProvider),
      vscode.workspace.registerFileSystemProvider(
        'jj-commits',
        commitIdFsProvider,
        options,
      ),
      vscode.workspace.registerFileSystemProvider(
        'jj-empty-file-system',
        emptyFsProvider,
        options,
      ),
      vscode.workspace.registerFileSystemProvider(
        'jj-file-id',
        fileIdFsProvider,
        options,
      ),
      vscode.workspace.registerFileSystemProvider(
        'jj-working-copy-parent',
        wcParentFsProvider,
        options,
      ),
      ...registerBaseCommands(
        this.api,
        () => this.workingCopy.getSelectedCommit(),
        {
          transformCopyFilePath: (filePath) =>
            this.transformCopyFilePath(filePath),
          isAutoMergeEditorEnabled: () => this.isAutoMergeEditorEnabled(),
        },
      ),
    );
    void this.updateWorkingCopy();
  }

  dispose() {
    this.isDisposed = true;
    removeFocusModeConfigCache();
    dispose(this.disposables);
  }

  protected transformCopyFilePath(filePath: string): string {
    return filePath;
  }

  protected isAutoMergeEditorEnabled(): boolean {
    return defaultIsAutoMergeEditorEnabled();
  }

  private async updateWorkingCopy(): Promise<void> {
    try {
      const repoState = await this.api.getRepoState();
      if (this.isDisposed) {
        return;
      }
      this.fileDecorationProvider.update(repoState);
      await this.workingCopy.update(repoState);
      if (this.isDisposed) {
        return;
      }
      const conflictedFiles = repoState.conflictedFiles.map((commitFile) => {
        const uri = getWorkspaceUri(commitFile.path);
        return uri.scheme === 'file' ? uri.fsPath : uri.path;
      });
      await vscode.commands.executeCommand(
        'setContext',
        'jj.conflictedFiles',
        conflictedFiles,
      );
    } catch (err: unknown) {
      if (!this.isDisposed) {
        logError(err);
      }
    }
  }
}

/** Contains all jj ui elements, including those that are only used externally. */
export class JjUi extends JjUiBase {
  constructor(context: vscode.ExtensionContext, api: Api) {
    const commitGraph = new ExtensionShapeImpl(api, new StateConverter());
    super(api, commitGraph.selectedCommitManager.onDidChange);
    this.disposables.push(
      commitGraph,
      vscode.window.registerWebviewViewProvider(
        CommitGraphViewProvider.viewType,
        new CommitGraphViewProvider(context.extensionUri, commitGraph),
        {
          webviewOptions: {
            retainContextWhenHidden: true,
          },
        },
      ),
    );
  }
}
