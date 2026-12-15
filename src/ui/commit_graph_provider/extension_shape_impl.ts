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
import {Api, Commit, CommitId, RepoState} from '../../api/api';
import {logAndShowUserError, logError} from '../../logging/logging';
import {dispose} from '../../utils/dispose';
import {HashSet} from '../../utils/hashset';
import {ExtensionShape, Order} from '../commit_graph/api/extension_shape';
import {WebviewShape} from '../commit_graph/api/webview_shape';
import {getFocusModeConfigCache} from '../config/focus_mode_config';
import {CommitOrderManager} from './commit_order_manager';
import {MultiSelectManager} from './multi_select_manager';
import {SelectedCommitManager} from './selected_commit_manager';
import {isElidedCommitHash, StateConverter} from './state_converter';

/**
 * Implementation of the ExtensionShape that the webview can use to call the
 * extension.
 */
export class ExtensionShapeImpl implements ExtensionShape, vscode.Disposable {
  private readonly multiSelectManager = new MultiSelectManager<CommitId>();
  private readonly disposables: vscode.Disposable[] = [];
  private readonly commitOrderManager = new CommitOrderManager();
  readonly selectedCommitManager = new SelectedCommitManager<Commit>();
  private webviewApi?: WebviewShape;
  private isDisposed = false;

  constructor(
    private readonly api: Api,
    private readonly stateConverter: StateConverter,
  ) {
    this.disposables.push(
      this.selectedCommitManager,
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (this.shouldSetOptions(event)) {
          this.refreshState();
        }
      }),
      getFocusModeConfigCache().onDidChangeConfiguration(() => {
        this.refreshState();
      }),
      this.api.onStateChanged(() => {
        void this.handleStateChanged();
      }),
    );
    if (this.stateConverter.onDidChange) {
      this.disposables.push(
        this.stateConverter.onDidChange(() => {
          this.refreshState();
        }),
      );
    }

    void this.api.getRepoState().then(
      (repoState) => {
        if (this.isDisposed) {
          return;
        }
        this.selectedCommitManager.updateCommits(repoState.commits);
      },
      (err: unknown) => {
        if (!this.isDisposed) {
          logError(err);
        }
      },
    );
  }

  setWebviewShape(webviewApi: WebviewShape): void {
    if (this.isDisposed) {
      return;
    }
    this.webviewApi = webviewApi;
  }

  clearWebviewShape(webviewApi: WebviewShape): void {
    if (this.webviewApi === webviewApi) {
      this.webviewApi = undefined;
    }
  }

  async $webviewReady(): Promise<void> {
    await this.setState();
  }

  private refreshState(): void {
    void this.setState().catch((err: unknown) => {
      if (!this.isDisposed) {
        logError(err);
      }
    });
  }

  private async handleStateChanged(): Promise<void> {
    try {
      const repoState = await this.api.getRepoState();
      if (this.isDisposed) {
        return;
      }
      this.selectedCommitManager.updateCommits(repoState.commits);
      await this.setState(repoState);
    } catch (err: unknown) {
      if (!this.isDisposed) {
        logError(err);
      }
    }
  }

  private async setState(repoState?: RepoState) {
    if (repoState === undefined) {
      repoState = await this.api.getRepoState();
    }
    if (this.isDisposed) {
      return;
    }
    const commitIds = new HashSet<CommitId>(
      repoState.commits.map((commit) => commit.id),
    );
    this.multiSelectManager.evictMissing(commitIds);
    const webviewApi = this.webviewApi;
    if (webviewApi === undefined) {
      return;
    }
    const state = this.stateConverter.createCommitGraphState(
      repoState,
      this.multiSelectManager.multiSelected,
    );
    try {
      await webviewApi.$setState({
        states: [state],
        options: {
          enableSearch: true,
        },
      });
    } catch (err: unknown) {
      if (this.isDisposed || this.webviewApi !== webviewApi) {
        return;
      }
      throw err;
    }
  }

  async $informNewOrder(
    _repoName: string | undefined,
    order: Order,
  ): Promise<void> {
    const wcHash =
      order.wcCommitIndex >= 0 &&
      order.wcCommitIndex < order.topToBottomOrder.length
        ? order.topToBottomOrder[order.wcCommitIndex]
        : undefined;
    const topToBottomOrder = order.topToBottomOrder
      .filter((hash) => !isElidedCommitHash(hash))
      .map((hash) => new CommitId(hash));
    this.multiSelectManager.setOrder(topToBottomOrder);
    if (topToBottomOrder.length > 0) {
      const wcCommitIndex =
        wcHash === undefined
          ? -1
          : topToBottomOrder.findIndex((id) => id.hex === wcHash);
      this.commitOrderManager.setOrder(
        topToBottomOrder,
        wcCommitIndex >= 0 ? wcCommitIndex : 0,
      );
    }
  }

  async $informContextMenuWillOpen(
    _repoName: string | undefined,
    _hash?: string,
  ): Promise<void> {
    // Not used.
  }

  async $executeCommand(
    _repoName: string | undefined,
    command: string,
    args?: unknown[],
  ): Promise<void> {
    await vscode.commands.executeCommand(command, ...(args ?? []));
  }

  async $onClick(
    _repoName: string | undefined,
    hash: string,
    metaKey: boolean,
    shiftKey: boolean,
  ): Promise<void> {
    if (isElidedCommitHash(hash)) {
      return;
    }
    const commitId = new CommitId(hash);
    this.multiSelectManager.onClick(commitId, metaKey, shiftKey);

    const onlySelected = this.multiSelectManager.getOnlySelected();
    if (onlySelected) {
      this.selectedCommitManager.updateSelectedCommit(
        await getCommit(this.api, onlySelected.hex),
      );
    } else {
      this.selectedCommitManager.updateSelectedCommit(undefined);
    }
    await this.setState();
  }

  async $clearMultiSelection(_repoName: string | undefined): Promise<void> {
    this.multiSelectManager.multiSelected.clear();
    this.selectedCommitManager.updateSelectedCommit(undefined);
    await this.setState();
  }

  async $dismissCallout(_dismissId: string): Promise<void> {}

  protected shouldSetOptions(event: vscode.ConfigurationChangeEvent): boolean {
    return (
      event.affectsConfiguration('jj.graph.showChangeId') ||
      event.affectsConfiguration('jj.graph.alwaysShowActions') ||
      event.affectsConfiguration('jj.graph.commitMetadataTextStyle') ||
      event.affectsConfiguration('jj.graph.renderMode')
    );
  }

  dispose(): void {
    this.isDisposed = true;
    this.webviewApi = undefined;
    dispose(this.disposables);
  }

  getCommitOrderManager(): CommitOrderManager {
    return this.commitOrderManager;
  }

  getMultiSelected(): HashSet<CommitId> {
    return this.multiSelectManager.multiSelected;
  }

  getSelectedCommit(): Commit | undefined {
    return this.selectedCommitManager.getSelectedCommit();
  }

  async openSearchBox(): Promise<void> {
    await this.webviewApi?.$openSearchBox();
  }
}

/**
 * Get the commit with the given hash.
 */
async function getCommit(api: Api, hash: string): Promise<Commit> {
  const repoState = await api.getRepoState();
  const commit = repoState.commits.find((commit) => commit.id.hex === hash);
  if (commit === undefined) {
    throw logAndShowUserError(`Commit ${hash} not found.`);
  }
  return commit;
}
