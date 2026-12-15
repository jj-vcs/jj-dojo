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
import {fakeVscode, installVscode} from '../testing/install_vscode';
import {getWorkspaceUri} from './workspace_uri';

describe('getWorkspaceUri', () => {
  beforeEach(() => {
    installVscode();
    fakeVscode().workspace.workspaceFolders = [
      {
        uri: vscode.Uri.file('/workspace/root'),
        name: 'root',
        index: 0,
      },
    ];
  });

  it('joins the workspace path with the first workspace folder URI', () => {
    expect(getWorkspaceUri('foo/bar.ts').toString()).toBe(
      vscode.Uri.file('/workspace/root/foo/bar.ts').toString(),
    );
  });

  it('throws an error when workspaceFolders is undefined', () => {
    (
      fakeVscode().workspace as unknown as {
        workspaceFolders: vscode.WorkspaceFolder[] | undefined;
      }
    ).workspaceFolders = undefined;
    expect(() => getWorkspaceUri('foo/bar.ts')).toThrowError(
      'No workspace folder found in workspaceFolders',
    );
  });

  it('throws an error when workspaceFolders is empty', () => {
    fakeVscode().workspace.workspaceFolders = [];
    expect(() => getWorkspaceUri('foo/bar.ts')).toThrowError(
      'No workspace folder found in workspaceFolders',
    );
  });
});
