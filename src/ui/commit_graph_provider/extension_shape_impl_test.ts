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

import 'jasmine';
import * as vscode from 'vscode';
import {Api, ChangeId, CommitId, OperationId, RepoState} from '../../api/api';
import {fakeCommit} from '../../testing/fakes';
import {installVscode} from '../../testing/install_vscode';
import {WebviewShape} from '../commit_graph/api/webview_shape';
import {removeFocusModeConfigCache} from '../config/focus_mode_config';
import {ExtensionShapeImpl} from './extension_shape_impl';
import {StateConverter} from './state_converter';

function createFakeApi(repoState: RepoState): Api {
  const onStateChangedEmitter = new vscode.EventEmitter<void>();
  return {
    onStateChanged: onStateChangedEmitter.event,
    waitUntilInitialized: async () => {},
    getRepoState: async () => repoState,
    getRepoAndWorkingCopyState: () => ({repoState, snapshotNumber: 0}),
    readFileAtCommit: async () => undefined,
    readFileById: async () => new Uint8Array(),
  };
}

function createWebviewSpy(): jasmine.SpyObj<WebviewShape> {
  const spy = jasmine.createSpyObj<WebviewShape>('WebviewShape', [
    '$setState',
    '$openSearchBox',
  ]);
  spy.$setState.and.resolveTo();
  spy.$openSearchBox.and.resolveTo();
  return spy;
}

describe('ExtensionShapeImpl elided row guards', () => {
  const baseCommit = fakeCommit({
    id: new CommitId('aaaa'),
    changeId: new ChangeId('base'),
    childIds: [new CommitId('bbbb'), new CommitId('dddd')],
    isImmutable: true,
    hasElidedParent: true,
  });
  const wcCommit = fakeCommit({
    id: new CommitId('bbbb'),
    changeId: new ChangeId('wc'),
    parentIds: [new CommitId('aaaa')],
    active: true,
  });
  const trunkCommit = fakeCommit({
    id: new CommitId('cccc'),
    changeId: new ChangeId('trunk'),
    elidedParentIds: [new CommitId('aaaa')],
    isImmutable: true,
  });
  const featureCommit = fakeCommit({
    id: new CommitId('dddd'),
    changeId: new ChangeId('feat'),
    parentIds: [new CommitId('aaaa')],
  });

  let controller: ExtensionShapeImpl;
  let webviewApi: jasmine.SpyObj<WebviewShape>;

  beforeEach(() => {
    installVscode();
    const repoState: RepoState = {
      opHead: new OperationId('op-1'),
      commits: [baseCommit, wcCommit, trunkCommit, featureCommit],
      conflictedFiles: [],
    };
    controller = new ExtensionShapeImpl(
      createFakeApi(repoState),
      new StateConverter(),
    );
    webviewApi = createWebviewSpy();
    controller.setWebviewShape(webviewApi);
  });

  afterEach(() => {
    controller.dispose();
    removeFocusModeConfigCache();
  });

  it('ignores clicks on current and retired elided rows', async () => {
    await controller.$onClick(undefined, 'dddd', false, false);
    webviewApi.$setState.calls.reset();

    await controller.$onClick(undefined, 'elided:aaaa:cccc', false, false);
    await controller.$onClick(undefined, 'elided:terminal', false, false);
    await controller.$onClick(undefined, 'elided:stale:hash', true, false);

    expect([...controller.getMultiSelected()].map((id) => id.hex)).toEqual([
      'dddd',
    ]);
    expect(controller.getSelectedCommit()?.id.hex).toBe('dddd');
    expect(webviewApi.$setState).not.toHaveBeenCalled();
  });

  it('filters elided hashes out of reported order and remaps wcCommitIndex', async () => {
    await controller.$informNewOrder(undefined, {
      childrenOrder: [],
      topToBottomOrder: [
        'cccc',
        'elided:aaaa:cccc',
        'elided:stale:hash',
        'bbbb',
        'aaaa',
        'elided:terminal',
      ],
      wcCommitIndex: 3,
    });

    const commits = [trunkCommit, baseCommit, wcCommit];
    controller.getCommitOrderManager().sortCommits(commits);
    expect(commits.map((c) => c.id.hex)).toEqual(['bbbb', 'aaaa', 'cccc']);
  });

  it('falls back to index 0 when wcCommitIndex points at an elided row and handles elided-only orders', async () => {
    await controller.$informNewOrder(undefined, {
      childrenOrder: [],
      topToBottomOrder: ['cccc', 'elided:aaaa:cccc', 'bbbb', 'aaaa'],
      wcCommitIndex: 1,
    });

    const commits = [baseCommit, wcCommit, trunkCommit];
    controller.getCommitOrderManager().sortCommits(commits);
    expect(commits.map((c) => c.id.hex)).toEqual(['cccc', 'bbbb', 'aaaa']);

    await expectAsync(
      controller.$informNewOrder(undefined, {
        childrenOrder: [],
        topToBottomOrder: [
          'elided:aaaa:cccc',
          'elided:terminal',
          'elided:terminal:cccc',
        ],
        wcCommitIndex: 0,
      }),
    ).toBeResolved();
  });
});
