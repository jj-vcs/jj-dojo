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

import {css, html, nothing} from 'lit';
import {customElement, property, state} from 'lit/decorators';
import {classMap} from 'lit/directives/class-map';
import {ifDefined} from 'lit/directives/if-defined';
import 'vscode-elements/main';
import type {ExtensionShape} from '../api/extension_shape';
import {
  type CommitGraphState,
  type TopBarButton,
  TopBarButtonStyle,
} from '../api/types';
import {TOP_BAR_HEIGHT} from './constants';
import {openContextMenu} from './context_menu_provider';
import {GARBAGE_SECTION_TARGET} from './drag_and_drop_state';
import {JjDragAndDropAllTargetsSubscriber} from './drag_and_drop_subscriber';

import './garbage_section';

@customElement('jj-top-bar')
class JjTopBar extends JjDragAndDropAllTargetsSubscriber {
  static override styles = css`
    :host {
      display: block;
      position: sticky;
      z-index: 10;
      top: 0px;
      background-color: var(
        --vscode-sideBarStickyScroll-background,
        var(--vscode-sideBar-background)
      );
    }
    .container {
      position: relative;
    }
    .container.is-dragging {
      min-height: ${TOP_BAR_HEIGHT + 2}px;
    }
    .container[scolled-down] {
      box-shadow: 0 4px 2px -2px var(--vscode-sideBarStickyScroll-shadow);
    }
    .top-bar {
      --item-radius: 5px;
      --btn-radius: var(--item-radius);
      --bar-gap: 4px;
      border-bottom: 1px solid
        var(
          --vscode-sideBarSectionHeader-border,
          var(--vscode-editorWidget-border)
        );
      box-sizing: border-box;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--bar-gap);
      padding: 3px 6px 4px;
    }
    .top-bar.is-hidden {
      visibility: hidden;
    }
    .garbage-overlay {
      position: absolute;
      inset: 0;
      height: auto;
      margin: 1px 5px 2px;
    }
    .top-bar[data-style='icon and label'] {
      --item-radius: 6px;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(56px, 1fr));
      align-items: stretch;
      padding-bottom: 5px;
    }
    .top-bar[data-style='label only'] {
      align-items: stretch;
      --bar-gap: 6px;
      padding: 4px 6px;
    }
    .top-bar[data-style='icon only'] {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(48px, 1fr));
      align-items: stretch;
      --bar-gap: 6px;
      padding: 4px 6px;
    }
    .top-bar[data-style='legacy'] {
      border-bottom: none;
      flex-wrap: nowrap;
      align-items: stretch;
      gap: 5px;
      padding: 5px;
      min-height: ${TOP_BAR_HEIGHT}px;
    }
    .top-bar[data-style='legacy'] vscode-button[isOnlyElement],
    .top-bar[data-style='legacy'] vscode-button-group[isOnlyElement] {
      width: calc(100% - 5px);
    }
    .top-bar[data-bordered] {
      --item-radius: 6px;
      --btn-radius: calc(var(--item-radius) - 1px);
      --bar-gap: 4px;
    }
    button {
      font-family: var(--vscode-font-family);
      margin: 0;
    }
    button:disabled {
      cursor: default;
    }
    .item.is-disabled,
    .item:not(.is-disabled) button:disabled {
      opacity: 0.4;
    }
    button:focus-visible {
      outline: 1px solid var(--vscode-focusBorder);
      outline-offset: -1px;
    }
    vscode-icon.action-icon {
      color: var(--vscode-icon-foreground, var(--vscode-foreground));
    }
    vscode-icon.primary-icon {
      color: var(--vscode-textLink-foreground, var(--vscode-button-background));
    }
    vscode-icon.chevron-icon {
      color: var(
        --vscode-descriptionForeground,
        var(--vscode-icon-foreground)
      );
    }
    .item {
      position: relative;
      display: inline-flex;
      align-items: stretch;
      box-sizing: border-box;
      border-radius: var(--item-radius);
      min-width: 0;
      max-width: 100%;
    }
    .top-bar[data-style='icon and label'] .item {
      display: flex;
    }
    .top-bar[data-style='label only'] .item {
      flex: 1 1 auto;
      display: flex;
      justify-content: center;
      min-height: 26px;
    }
    .top-bar[data-style='icon only'] .item {
      display: flex;
      justify-content: center;
      min-height: 26px;
    }
    .top-bar[data-bordered] .item {
      border: 1px solid
        var(
          --vscode-contrastBorder,
          color-mix(in srgb, var(--vscode-foreground) 14%, transparent)
        );
    }
    .top-bar:not([data-bordered]) .item.is-primary:not(:last-child)::after {
      content: '';
      position: absolute;
      right: calc(var(--bar-gap) / -2 - 0.5px);
      top: 4px;
      bottom: 4px;
      width: 1px;
      background-color: var(
        --vscode-contrastBorder,
        color-mix(in srgb, var(--vscode-foreground) 20%, transparent)
      );
      pointer-events: none;
    }
    .top-bar[data-style='icon and label']:not([data-bordered])
      .item.is-primary:not(:last-child)::after {
      top: 6px;
      bottom: 6px;
    }
    .main {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 0;
      overflow: hidden;
      background: transparent;
      border: none;
      border-radius: var(--btn-radius);
      color: var(--vscode-foreground);
      font-weight: 500;
      cursor: pointer;
      transition: background-color 120ms ease;
    }
    .main:not(:disabled):hover {
      background-color: var(
        --vscode-toolbar-hoverBackground,
        var(--vscode-list-hoverBackground)
      );
    }
    .top-bar[data-style='icon only']
      .item.is-primary
      .main:not(:disabled):hover {
      background-color: color-mix(
        in srgb,
        var(--vscode-textLink-foreground, var(--vscode-button-background)) 16%,
        transparent
      );
    }
    .main:not(:disabled):not(:focus-visible):hover,
    .chevron:not(:disabled):not(:focus-visible):hover {
      outline: 1px dashed var(--vscode-toolbar-hoverOutline, transparent);
      outline-offset: -1px;
    }
    .is-split .main {
      position: relative;
      border-top-right-radius: 0;
      border-bottom-right-radius: 0;
    }
    .is-split .main::after {
      content: '';
      position: absolute;
      right: 0;
      top: 6px;
      bottom: 6px;
      width: 1px;
      background-color: var(
        --vscode-contrastBorder,
        color-mix(in srgb, var(--vscode-foreground) 18%, transparent)
      );
      opacity: 0.45;
      transition: opacity 120ms ease;
      pointer-events: none;
    }
    .item.is-split:has(button:not(:disabled):hover) .main::after {
      opacity: 1;
    }
    .top-bar[data-style='icon and label'] .main {
      flex: 1 1 auto;
      flex-direction: column;
      gap: 2px;
      padding: 4px 2px 3px;
    }
    .top-bar[data-style='icon and label'] .is-split .main {
      padding-left: 4px;
      padding-right: 4px;
    }
    .top-bar[data-style='icon and label'] .is-split .main::after {
      top: 7px;
      bottom: 7px;
    }
    .top-bar[data-style='label only'] .main {
      flex: 0 1 auto;
      padding: 0 6px;
      font-size: calc(var(--vscode-font-size, 13px) * 12 / 13);
      line-height: 1.33;
      white-space: nowrap;
    }
    .top-bar[data-style='label only'] .is-split .main {
      padding: 0 5px 0 6px;
    }
    .top-bar[data-style='label only'][data-bordered] .main {
      flex: 1 1 auto;
    }
    .top-bar[data-style='icon only'] .main {
      flex: 0 1 auto;
      min-width: 28px;
      padding: 0 7px;
      font-size: calc(var(--vscode-font-size, 13px) * 11.5 / 13);
    }
    .top-bar[data-style='icon only'] .is-split .main {
      padding: 0 6px 0 7px;
    }
    .top-bar[data-style='icon only'][data-bordered] .main {
      flex: 1 1 auto;
    }
    .label {
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .top-bar[data-style='icon and label'] .label {
      font-size: calc(var(--vscode-font-size, 13px) * 10.5 / 13);
      line-height: 1.24;
    }
    .chevron {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: 0 0 auto;
      background: transparent;
      border: none;
      border-radius: 0 var(--btn-radius) var(--btn-radius) 0;
      cursor: pointer;
      transition: background-color 120ms ease;
    }
    .chevron:not(:disabled):hover {
      background-color: var(
        --vscode-toolbar-activeBackground,
        var(
          --vscode-toolbar-hoverBackground,
          var(--vscode-list-hoverBackground)
        )
      );
    }
    .top-bar[data-style='icon and label'] .chevron {
      padding: 0 3px;
    }
    .top-bar[data-style='label only'] .chevron {
      width: 16px;
      padding: 0;
    }
    .top-bar[data-style='icon only'] .chevron {
      width: 17px;
      padding: 0;
    }
  `;

  @property({attribute: false}) extensionApi!: ExtensionShape;
  @property({attribute: false}) state!: CommitGraphState;

  /**
   * If there are many commits in the graph, a user can scroll down to see more
   * commits. When it's scrolled down, this variable should be set to true,
   * so the top bar can show a bottom box shadow to give a visual cue that the
   * top bar is sticky.
   */
  @state() private scrolledDown = false;

  override connectedCallback() {
    super.connectedCallback();
    window.addEventListener('scroll', this.scollEventListener);
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('scroll', this.scollEventListener);
  }

  scollEventListener = () => {
    this.scrolledDown = window.scrollY > 0;
  };

  override render() {
    const isDragged = this.dragged !== undefined;
    return html`
      <div
        class=${classMap({container: true, 'is-dragging': isDragged})}
        ?scolled-down=${this.scrolledDown}
        @click=${() => {
          void this.extensionApi.$clearMultiSelection(this.state.repoName);
        }}
        @contextmenu=${this.openTopBarContextMenu}
      >
        ${this.renderBody(isDragged)}
      </div>
    `;
  }

  private renderBody(isDragged: boolean) {
    return html`
      ${this.renderButtonGroup(isDragged)}
      ${isDragged ? this.renderGarbageSection() : nothing}
    `;
  }

  private renderButtonGroup(isDragged: boolean) {
    const style =
      this.state.options.topBarButtonStyle ??
      (this.state.topBarButtons.some((button) => button.left.icon !== undefined)
        ? TopBarButtonStyle.ICON_AND_LABEL
        : TopBarButtonStyle.LABEL_ONLY);
    const isLegacy = style === TopBarButtonStyle.LEGACY;
    const showBorder = !isLegacy && this.state.options.topBarButtonBorder === true;
    const isOnlyElement = this.state.topBarButtons.length === 1;
    return html`
      <div
        class=${classMap({'top-bar': true, 'is-hidden': isDragged})}
        data-style=${style}
        ?data-bordered=${showBorder}
        ?inert=${isDragged}
        aria-hidden=${ifDefined(isDragged ? 'true' : undefined)}
      >
        ${this.state.topBarButtons.map((button, index) =>
          isLegacy
            ? this.renderLegacyButton(button, isOnlyElement)
            : this.renderButton(button, index, style),
        )}
      </div>
    `;
  }

  private renderLegacyButton(button: TopBarButton, isOnlyElement: boolean) {
    const {left, right} = button;
    if (right === undefined) {
      return html`
        <vscode-button
          data-top-bar-action
          ?isOnlyElement=${isOnlyElement}
          ?disabled=${left.disabled}
          title=${ifDefined(left.command.tooltip || undefined)}
          @click=${(event: MouseEvent) => {
            this.executeButtonCommand(event, left);
          }}
          >${left.command.title}</vscode-button
        >
      `;
    }
    const chevronLabel = left.command.title
      ? `More ${left.command.title} options`
      : 'More options';
    return html`
      <vscode-button-group ?isOnlyElement=${isOnlyElement}>
        <vscode-button
          data-top-bar-action
          ?isOnlyElement=${isOnlyElement}
          ?disabled=${left.disabled}
          title=${ifDefined(left.command.tooltip || undefined)}
          @click=${(event: MouseEvent) => {
            this.executeButtonCommand(event, left);
          }}
          >${left.command.title}</vscode-button
        >
        <vscode-button
          data-top-bar-chevron
          ?disabled=${right.disabled}
          icon="chevron-down"
          aria-label=${chevronLabel}
          title=${chevronLabel}
          @click=${(event: MouseEvent) => {
            this.openSplitMenu(event, left, right);
          }}
        ></vscode-button>
      </vscode-button-group>
    `;
  }

  private renderButton(
    button: TopBarButton,
    index: number,
    style: TopBarButtonStyle,
  ) {
    const {left, right} = button;
    const isSplit = right !== undefined;
    const isPrimary = index === 0;
    const isDisabled = left.disabled && (right === undefined || right.disabled);
    const icon = style === TopBarButtonStyle.LABEL_ONLY ? undefined : left.icon;
    const isIconOnly = style === TopBarButtonStyle.ICON_ONLY;
    const showLabel = !isIconOnly || icon === undefined;
    const {title, tooltip} = left.command;
    const normalizedTitle = title || undefined;
    const normalizedTooltip = tooltip || undefined;
    const buttonTitle =
      isIconOnly &&
      normalizedTitle &&
      normalizedTooltip &&
      normalizedTitle !== normalizedTooltip
        ? `${normalizedTitle} — ${normalizedTooltip}`
        : (normalizedTooltip ?? (isIconOnly ? normalizedTitle : undefined));
    const ariaLabel = isIconOnly
      ? (normalizedTitle ?? normalizedTooltip)
      : undefined;

    return html`
      <div
        class=${classMap({
          item: true,
          'is-split': isSplit,
          'is-primary': isPrimary,
          'is-disabled': isDisabled,
        })}
      >
        <button
          type="button"
          class="main"
          data-top-bar-action
          ?disabled=${left.disabled}
          aria-label=${ifDefined(ariaLabel)}
          title=${ifDefined(buttonTitle)}
          @click=${(event: MouseEvent) => {
            this.executeButtonCommand(event, left);
          }}
        >
          ${icon
            ? html`<vscode-icon
                class=${classMap({
                  'action-icon': true,
                  'primary-icon': isPrimary,
                })}
                name=${icon}
                .size=${15}
              ></vscode-icon>`
            : nothing}
          ${showLabel ? html`<span class="label">${title}</span>` : nothing}
        </button>
        ${isSplit ? this.renderSplitChevron(left, right) : nothing}
      </div>
    `;
  }

  private renderSplitChevron(
    left: TopBarButton['left'],
    right: NonNullable<TopBarButton['right']>,
  ) {
    const label = left.command.title
      ? `More ${left.command.title} options`
      : 'More options';
    return html`
      <button
        type="button"
        class="chevron"
        data-top-bar-chevron
        ?disabled=${right.disabled}
        aria-label=${label}
        aria-haspopup="menu"
        title=${label}
        @click=${(event: MouseEvent) => {
          this.openSplitMenu(event, left, right);
        }}
      >
        <vscode-icon
          class="chevron-icon"
          name="chevron-down"
          .size=${10}
        ></vscode-icon>
      </button>
    `;
  }

  private executeButtonCommand(
    event: MouseEvent,
    left: TopBarButton['left'],
  ) {
    event.stopPropagation();
    if (left.disabled) {
      return;
    }
    void this.extensionApi.$executeCommand(
      this.state.repoName,
      left.command.command,
      left.command.arguments,
    );
  }

  private openSplitMenu(
    event: MouseEvent,
    left: TopBarButton['left'],
    right: NonNullable<TopBarButton['right']>,
  ) {
    event.stopPropagation();
    if (right.disabled || !(event.currentTarget instanceof HTMLElement)) {
      return;
    }
    const target = event.currentTarget.getBoundingClientRect();
    openContextMenu({
      dataVscodeContext: JSON.stringify({
        origin: right.origin,
        primaryCommand: left.command.command,
        preventDefaultContextMenuItems: true,
      }),
      clientX: target.left,
      clientY: target.bottom,
    });
  }

  private readonly openTopBarContextMenu = (event: MouseEvent) => {
    event.stopPropagation();
    event.preventDefault();
    openContextMenu({
      dataVscodeContext: JSON.stringify({
        origin: 'topBar',
        preventDefaultContextMenuItems: true,
      }),
      clientX: event.clientX,
      clientY: event.clientY,
    });
  };

  private renderGarbageSection() {
    return html`<jj-garbage-section
      class="garbage-overlay"
      .subscribedTarget=${GARBAGE_SECTION_TARGET}
      .extensionApi=${this.extensionApi}
      .state=${this.state}
    ></jj-garbage-section>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'jj-top-bar': JjTopBar;
  }
}
