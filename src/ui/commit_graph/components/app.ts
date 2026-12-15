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

import {
  countUnfocusedCommits,
  getFocusedCommits,
} from '../algorithms/focus_mode';
import {createCommitNodes} from '../algorithms/preprocess';
import {css, html} from 'lit';
import {customElement, property, query, state} from 'lit/decorators';
import {styleMap} from 'lit/directives/style-map';
import 'vscode-elements/main';
import type {ExtensionShape} from '../api/extension_shape';
import type {CommitGraphState, WebviewState} from '../api/types';
import {CommitNode, RenderMode} from '../api/types';
import {JjResizeController} from './resize_controller';
import {JjSearchBox} from './search_box';

import './search_box';
import './commit_graph';

interface StateAndNodes {
  state: CommitGraphState;
  /** All nodes of the graph sorted by their y-coordinate in descending order. */
  sortedNodes: CommitNode[];
}

/**
 * Root of the commit graph app.
 */
@customElement('jj-app')
export class JjApp extends JjResizeController {
  static override styles = css`
    :host {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
  `;

  @property({attribute: false}) extensionApi?: ExtensionShape;
  @property({attribute: false}) states: StateAndNodes[] = [];
  @state() enableSearch = false;

  @query('jj-search-box')
  private readonly searchBox?: JjSearchBox;

  async openSearchBox() {
    await this.searchBox?.openSearchBox();
  }

  async setState(webviewState: WebviewState) {
    this.states = [];
    for (const state of webviewState.states) {
      const commits = state.options.disableFocusMode
        ? getFocusedCommits(state.commits)
        : state.commits;
      const nodesMap = createCommitNodes(commits);
      const sortedNodes = [...nodesMap.values()].sort((a, b) => b.y - a.y);
      void this.extensionApi?.$informNewOrder(state.repoName, {
        childrenOrder: sortedNodes.map((node) => ({
          parentHash: node.hash,
          childrenHashes: node.children.map((child) => child.node.hash),
        })),
        topToBottomOrder: sortedNodes.map((node) => node.hash),
        wcCommitIndex: sortedNodes.findIndex((node) => node.active),
      });
      state.multiSelectionMode =
        sortedNodes.filter((commit) => commit.isMultiSelected).length > 1;
      state.unfocusedCommits = countUnfocusedCommits(state.commits, commits);
      this.states.push({
        state,
        sortedNodes,
      });
    }
    this.enableSearch = webviewState.options.enableSearch;
    // Wait for the next animation frame to ensure that the UI has been
    // updated with the new states.
    return new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        resolve();
      });
    });
  }

  override render() {
    const extensionApi = this.extensionApi;
    if (!extensionApi) {
      return html``;
    }
    return html`${this.renderSearchBox()}${this.states.map(
      ({state, sortedNodes}) => {
        return html` <jj-commit-graph
          style=${styleMap({
            width: this.renderedWidth ? `${this.renderedWidth}px` : '100%',
          })}
          .extensionApi=${extensionApi}
          .state=${{
            ...state,
            options: {
              ...state.options,
              renderMode: this.calculateRenderMode(state),
            },
          }}
          .sortedNodes=${sortedNodes}
          @contextmenu=${async (event: MouseEvent) => {
            // Eat the context menu event. Otherwise VS Code shows a default
            // Cut/Copy/Paste menu that doesn't do anything.
            event.preventDefault();
          }}
        ></jj-commit-graph>`;
      },
    )}`;
  }

  private renderSearchBox() {
    if (this.enableSearch) {
      return html`<jj-search-box> </jj-search-box>`;
    }
    return html``;
  }

  private calculateRenderMode(state: CommitGraphState): RenderMode {
    if (state.options.renderMode !== RenderMode.AUTO) {
      return state.options.renderMode;
    }
    const renderedWidth = this.renderedWidth ?? this.computeWidth();
    // Render as one line if width is larger than 400 pixels. This is
    // just an arbitrarily chosen number that I found works fine. We could
    // do something fancier in the future, such as calculating the remaining
    // space for the commit description (i.e. total width minus change id width
    // minus bookmark chip widths), and use that as the condition for one vs
    // two lines.
    const WIDTH_THRESHOLD = 400;
    return renderedWidth > WIDTH_THRESHOLD
      ? RenderMode.ONE_LINE
      : RenderMode.TWO_LINE;
  }

  private readonly onClick = (event: MouseEvent) => {
    if ((event.target as HTMLElement).id !== 'jj-app') {
      for (const state of this.states) {
        void this.extensionApi?.$clearMultiSelection(state.state.repoName);
      }
    }
  };

  override connectedCallback() {
    super.connectedCallback();
    window.addEventListener('click', this.onClick);
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('click', this.onClick);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'jj-app': JjApp;
  }
}
