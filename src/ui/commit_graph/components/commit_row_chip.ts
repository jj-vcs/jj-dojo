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

import {LitElement, css, html} from 'lit';
import {customElement, property, state} from 'lit/decorators';
import {ifDefined} from 'lit/directives/if-defined';
import type {ExtensionShape} from '../api/extension_shape';
import type {Chip, CommitGraphState, SplitChip} from '../api/types';
import {openContextMenu} from '../components/context_menu_provider';
import {isMac} from './user_agent';
import {getSearchBoxManager} from './search_box_state';

import './codicon';

/**
 * Returns whether either side of a split chip opts into dynamic truncation.
 */
export function isSplitChipTruncatable(chip: SplitChip): boolean {
  return Boolean(chip.left.truncateToFit || chip.right?.chip.truncateToFit);
}

/**
 * A component that renders a single bookmark chip.
 */
@customElement('jj-commit-row-split-chip')
export class JjCommitRowSplitChip extends LitElement {
  @property({attribute: false}) extensionApi!: ExtensionShape;
  @property({attribute: false}) state!: CommitGraphState;
  @property({attribute: false}) chip!: SplitChip;
  @property({attribute: false}) opacity!: string;

  @state() private isHovered = false;

  static override styles = css`
    :host {
      display: flex;
      flex-shrink: 0;
    }
  `;

  override connectedCallback() {
    super.connectedCallback();
    this.addEventListener('mouseenter', () => (this.isHovered = true));
    this.addEventListener('mouseleave', () => (this.isHovered = false));
  }

  override render() {
    if (this.chip.right) {
      return html`
        <jj-commit-row-split-chip-internal
          ?truncatable=${isSplitChipTruncatable(this.chip)}
          .state=${this.state}
          .extensionApi=${this.extensionApi}
          .chip=${this.chip}
          .isHovered=${this.isHovered}
          style="opacity: ${this.opacity};"
          @contextmenu=${this.openContextMenu}
        >
        </jj-commit-row-split-chip-internal>
      `;
    }
    return html`
      <jj-commit-row-chip-internal
        ?truncatable=${Boolean(this.chip.left.truncateToFit)}
        .state=${this.state}
        .extensionApi=${this.extensionApi}
        .chip=${this.chip.left}
        .isHovered=${this.isHovered}
        style="opacity: ${this.opacity};"
        @contextmenu=${this.openContextMenu}
      >
      </jj-commit-row-chip-internal>
    `;
  }

  private readonly openContextMenu = (event: MouseEvent) => {
    if (this.chip.vscodeContext === undefined) {
      return;
    }
    // Stop the event from bubbling up and triggering the context menu for the
    // commit row to open.
    event.stopPropagation();
    // Prevent the browser default (i.e. non-vscode) context menu from opening.
    event.preventDefault();
    openContextMenu({
      dataVscodeContext: JSON.stringify({
        ...this.chip.vscodeContext,
        preventDefaultContextMenuItems: true,
      }),
      clientX: event.clientX,
      clientY: event.clientY,
    });
  };
}

@customElement('jj-commit-row-split-chip-internal')
class JjCommitRowSplitChipInternal extends LitElement {
  static override styles = css`
    :host([truncatable]) {
      display: flex;
      min-width: 0;
      max-width: 100%;
    }
    .wrapper {
      display: flex;
      flex-direction: row;
      border-width: 1px;
      border-style: solid;
      border-radius: 8px;
      overflow: hidden;
    }
    :host([truncatable]) .wrapper {
      min-width: 0;
      max-width: 100%;
    }
  `;

  @property({attribute: false}) extensionApi!: ExtensionShape;
  @property({attribute: false}) state!: CommitGraphState;
  @property({attribute: false}) chip!: SplitChip;
  @property({attribute: false}) isHovered = false;

  override render() {
    return html`
      <div
        class="wrapper"
        style="border-color: ${this.chip.right?.borderColor ?? 'transparent'};"
      >
        <jj-commit-row-chip-content
          ?truncatable=${Boolean(this.chip.left.truncateToFit)}
          .state=${this.state}
          .extensionApi=${this.extensionApi}
          .chip=${this.chip.left}
          .isHovered=${this.isHovered}
        >
        </jj-commit-row-chip-content>
        ${this.chip.right
          ? html`<jj-commit-row-chip-content
              ?truncatable=${Boolean(this.chip.right.chip.truncateToFit)}
              .state=${this.state}
              .extensionApi=${this.extensionApi}
              .chip=${this.chip.right.chip}
              .isHovered=${this.isHovered}
            >
            </jj-commit-row-chip-content>`
          : html``}
      </div>
    `;
  }
}

@customElement('jj-commit-row-chip-internal')
class JjCommitRowChipInternal extends LitElement {
  static override styles = css`
    :host([truncatable]) {
      display: flex;
      min-width: 0;
      max-width: 100%;
    }
    .wrapper {
      border-width: 1px;
      border-style: solid;
      border-radius: 8px;
      overflow: hidden;
      padding: 0 2px;
    }
    :host([truncatable]) .wrapper {
      display: flex;
      min-width: 0;
      max-width: 100%;
    }
  `;

  @property({attribute: false}) extensionApi!: ExtensionShape;
  @property({attribute: false}) state!: CommitGraphState;
  @property({attribute: false}) chip!: Chip;
  @property({attribute: false}) isHovered = false;

  override render() {
    return html`<div
      class="wrapper"
      style="
        border-color: ${this.chip.color.border};
        background-color: ${this.chip.color.background};
      "
    >
      <jj-commit-row-chip-content
        ?truncatable=${Boolean(this.chip.truncateToFit)}
        .state=${this.state}
        .extensionApi=${this.extensionApi}
        .isHovered=${this.isHovered}
        .chip=${{
          ...this.chip,
          color: {
            ...this.chip.color,
            // Don't set the background color again, otherwise colors with
            // transparency will overlap and show a darker color.
            background: 'transparent',
          },
        }}
      >
      </jj-commit-row-chip-content>
    </div>`;
  }
}

@customElement('jj-commit-row-chip-content')
class JjCommitRowChipContent extends LitElement {
  static override styles = css`
    :host(:not([truncatable])) {
      flex-shrink: 0;
    }
    :host([truncatable]) {
      display: flex;
      flex: 0 1 auto;
      min-width: 0;
      overflow: hidden;
    }
    :host([truncatable]) > a,
    :host([truncatable]) > span {
      display: flex;
      min-width: 0;
      max-width: 100%;
      overflow: hidden;
    }
    .chip {
      display: flex;
      justify-content: center;
      align-items: center;
      height: 18px;
      line-height: 17px;
      padding: 0 4px;
      gap: 2px;

      flex-grow: 1;

      /** Don't allow selecting text in the chip. */
      user-select: none;
    }
    :host([truncatable]) .chip {
      justify-content: flex-start;
      min-width: 0;
      max-width: 100%;
      overflow: hidden;
    }
    .chip-text {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      min-width: 0;
    }
    :host([truncatable]) jj-codicon {
      flex-shrink: 0;
    }
    .chip[underlineOnHover]:hover {
      text-decoration: underline;
    }
    a {
      text-decoration: none;
      display: flex;
    }
    span[cursorPointer] {
      cursor: pointer;
    }
  `;

  @property({attribute: false}) extensionApi!: ExtensionShape;
  @property({attribute: false}) state!: CommitGraphState;
  @property({attribute: false}) chip!: Chip;
  @property({attribute: false}) isHovered = false;

  @state() private isSearchBoxOpen = getSearchBoxManager().isSearchBoxOpen();

  override connectedCallback() {
    super.connectedCallback();
    this.isSearchBoxOpen = getSearchBoxManager().isSearchBoxOpen();
    getSearchBoxManager().subscribe(this.onSearchBoxStateChanged);
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    getSearchBoxManager().unsubscribe(this.onSearchBoxStateChanged);
  }

  private readonly onSearchBoxStateChanged = (isOpen: boolean) => {
    this.isSearchBoxOpen = isOpen;
  };

  override render() {
    if (
      !this.getDisplayText() &&
      this.chip.codiconBefore === undefined &&
      this.chip.codiconAfter === undefined
    ) {
      return html``;
    }
    const command = this.chip.command;
    if (command !== undefined) {
      return html`<span
        .style="min-width: ${this.chip.minWidth ?? 0}px;"
        ?cursorPointer=${Boolean(this.chip.link || this.chip.command)}
        @click=${(event: MouseEvent) => {
          // Prevent parent elements from considering clicking bookmark
          // chips as multi-select events.
          event.stopPropagation();
          void this.extensionApi.$executeCommand(
            this.state.repoName,
            command.command,
            command.arguments,
          );
        }}
      >
        ${this.renderChip()}
      </span>`;
    }
    if (this.chip.link !== undefined) {
      return html`<a
        .style="min-width: ${this.chip.minWidth ?? 0}px;"
        draggable="false"
        href="${this.chip.link ?? ''}"
        @auxclick=${(event: MouseEvent) => {
          // When event.button === 1, it's a mouse middle click.
          if (event.button === 1) {
            // Convert it to normal ctrl+click so that it opens the link in a
            // new tab.
            event.currentTarget?.dispatchEvent(
              new MouseEvent('click', {
                // Use 1 to inform the @click handler that this is an auxiliary button click.
                // This satisfies the button definitions in
                // https://developer.mozilla.org/en-US/docs/Web/API/MouseEvent/MouseEvent,
                // though using 1 to pass the information is just an implementation detail here.
                button: 1,
                metaKey: true,
                ctrlKey: true,
                bubbles: true,
                cancelable: true,
              }),
            );
            event.stopPropagation();
          }
        }}
        @click=${(event: MouseEvent) => {
          const isMacOs = isMac();
          const isCmdCtrlKey =
            (isMacOs && event.metaKey) || (!isMacOs && event.ctrlKey);
          const isMiddleClick = event.button === 1;
          if (!isMiddleClick && isCmdCtrlKey) {
            // Prevent parent elements from considering clicking bookmark
            // chips as multi-select events.
            event.stopPropagation();
            // If we were to do event.preventDefault() here, the ctrl+click
            // (or meta+click on Mac) would switch focus to the newly opened
            // tab. So let's stop propagation to keep the original behavior.
          } else {
            // Normally we'd want to use `event.stopPropagation()` here just like
            // above to prevent parent elements from considering the click as
            // a multi-select event. However, VS Code has certain limitations
            // that prevent us from doing that. In order to ensure the links
            // from webviews are safe, VS Code intercepts click events from the
            // webview, and has its own logic to open links. If we use
            // `event.stopPropagation()` here, this causes VS Code to be unable
            // to intercept the click event. As a result, the browser default
            // behavior kicks in and opens the link inside the webview. This
            // causes the browser Content Security Policy to kick in, and the
            // webview is destroyed with an error message saying:
            //      Refused to frame 'https://<the-href-link>' because it violates the following
            //      Content Security Policy directive: "frame-src 'self' blob: https://*.scf.usercontent.goog/".
            // To work around this, we don't call `event.stopPropagation()`,
            // but instead call `event.preventDefault()`. In the parent element,
            // we check whether event.defaultPrevented is true, and if so, we
            // disregard the click event.
            event.preventDefault();
          }
        }}
      >
        ${this.renderChip()}
      </a>`;
    }
    return this.renderChip();
  }

  private renderChip() {
    return html`<span
      class="chip"
      ?underlineOnHover=${this.chip.underlineOnHover ?? false}
      title=${ifDefined(this.chip.tooltip)}
      style="
      background-color: ${this.chip.color.background};
      color: ${this.chip.color.foreground};
      white-space: nowrap;
    "
    >
      ${this.renderCodicon(this.chip.codiconBefore, this.chip.color.foreground)}
      ${this.chip.truncateToFit
        ? html`<span class="chip-text">${this.getDisplayText()}</span>`
        : this.getDisplayText()}
      ${this.renderCodicon(this.chip.codiconAfter, this.chip.color.foreground)}
    </span>`;
  }

  private getDisplayText(): string | undefined {
    if (this.isSearchBoxOpen && this.chip.searchText) {
      return this.chip.searchText;
    }
    if (this.isHovered && this.chip.textOnHover) {
      return this.chip.textOnHover;
    }
    return this.chip.text;
  }

  private renderCodicon(codicon: string | undefined, color: string) {
    if (codicon === undefined) {
      return html``;
    }
    return html` <jj-codicon .codicon=${codicon} .color=${color}></jj-codicon>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'jj-commit-row-chip-internal': JjCommitRowChipInternal;
    'jj-commit-row-split-chip-internal': JjCommitRowSplitChipInternal;
    'jj-commit-row-chip-content': JjCommitRowChipContent;
    'jj-commit-row-split-chip': JjCommitRowSplitChip;
  }
}
