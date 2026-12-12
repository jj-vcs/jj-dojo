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
import {CommitOrderManager} from './commit_order_manager';
import {MultiSelectManager} from './multi_select_manager';
import {SelectedCommitManager} from './selected_commit_manager';
import {createCommitGraphState, isElidedCommitHash} from './state_converter';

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
  private operationChain: Promise<void> = Promise.resolve();
  private isDisposed = false;

  constructor(private readonly api: Api) {
    this.disposables.push(
      this.selectedCommitManager,
      this.api.onStateChanged(() => {
        this.runBackground(() => this.syncState({pushToWebview: true}));
      }),
    );

    this.runBackground(() => this.syncState({pushToWebview: false}));
  }

  setWebviewShape(webviewApi: WebviewShape): void {
    if (!this.isDisposed) {
      this.webviewApi = webviewApi;
    }
  }

  clearWebviewShape(webviewApi: WebviewShape): void {
    if (this.webviewApi === webviewApi) {
      this.webviewApi = undefined;
    }
  }

  async $webviewReady(): Promise<void> {
    await this.enqueue(() => this.syncState({pushToWebview: true}));
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.operationChain.then(fn, fn);
    this.operationChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private runBackground(fn: () => Promise<void>): void {
    void this.enqueue(fn).catch((err: unknown) => {
      if (!this.isDisposed) {
        logError(err);
      }
    });
  }

  private async fetchRepoState(): Promise<RepoState | undefined> {
    if (this.isDisposed) {
      return undefined;
    }
    try {
      const repoState = await this.api.getRepoState();
      return this.isDisposed ? undefined : repoState;
    } catch (err: unknown) {
      if (this.isDisposed) {
        return undefined;
      }
      throw err;
    }
  }

  private async pushState(repoState: RepoState): Promise<void> {
    const webviewApi = this.webviewApi;
    if (this.isDisposed || webviewApi === undefined) {
      return;
    }
    const state = createCommitGraphState(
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

  private async syncState(options: {pushToWebview: boolean}): Promise<void> {
    const repoState = await this.fetchRepoState();
    if (repoState === undefined) {
      return;
    }
    const commitIds = new HashSet<CommitId>(
      repoState.commits.map((commit) => commit.id),
    );
    this.multiSelectManager.evictMissing(commitIds);
    this.syncSelectedCommit(repoState.commits);
    if (options.pushToWebview) {
      await this.pushState(repoState);
    }
  }

  private syncSelectedCommit(commits: readonly Commit[]): void {
    const onlySelected = this.multiSelectManager.getOnlySelected();
    const hasWorkingCopy = commits.some((commit) => commit.active);
    const selectedCommit =
      onlySelected && hasWorkingCopy
        ? commits.find((commit) => commit.id.hex === onlySelected.hex)
        : undefined;
    if (selectedCommit === undefined) {
      this.selectedCommitManager.updateSelectedCommit(undefined);
      this.selectedCommitManager.updateCommits(commits);
      return;
    }
    const currentSelectedHex =
      this.selectedCommitManager.getSelectedCommit()?.id.hex;
    this.selectedCommitManager.updateCommits(commits);
    if (currentSelectedHex !== selectedCommit.id.hex) {
      this.selectedCommitManager.updateSelectedCommit(selectedCommit);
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
    if (this.isDisposed || isElidedCommitHash(hash)) {
      return;
    }
    await this.enqueue(async () => {
      const repoState = await this.fetchRepoState();
      if (repoState === undefined) {
        return;
      }
      const commitIds = new HashSet<CommitId>(
        repoState.commits.map((commit) => commit.id),
      );
      this.multiSelectManager.evictMissing(commitIds);
      const commitId = new CommitId(hash);
      if (!commitIds.has(commitId)) {
        this.syncSelectedCommit(repoState.commits);
        await this.pushState(repoState);
        throw logAndShowUserError(`Commit ${hash} not found.`);
      }
      this.multiSelectManager.onClick(commitId, metaKey, shiftKey);
      this.syncSelectedCommit(repoState.commits);
      await this.pushState(repoState);
    });
  }

  async $clearMultiSelection(_repoName: string | undefined): Promise<void> {
    if (this.isDisposed) {
      return;
    }
    await this.enqueue(async () => {
      const repoState = await this.fetchRepoState();
      if (repoState === undefined) {
        return;
      }
      this.multiSelectManager.multiSelected.clear();
      this.syncSelectedCommit(repoState.commits);
      await this.pushState(repoState);
    });
  }

  async $dismissCallout(_dismissId: string): Promise<void> {}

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
    const webviewApi = this.webviewApi;
    if (this.isDisposed || webviewApi === undefined) {
      return;
    }
    await webviewApi.$openSearchBox();
  }
}
