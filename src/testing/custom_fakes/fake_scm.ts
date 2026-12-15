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
import 'jasmine';

export class FakeSourceControlResourceGroup
  implements vscode.SourceControlResourceGroup
{
  resourceStates: vscode.SourceControlResourceState[] = [];
  hideWhenEmpty?: boolean;

  constructor(
    readonly id: string,
    public label: string,
  ) {}

  dispose(): void {}
}

export class FakeSourceControl implements vscode.SourceControl {
  readonly inputBox: vscode.SourceControlInputBox = {
    value: '',
    placeholder: '',
    enabled: true,
    visible: true,
  };
  count?: number;
  quickDiffProvider?: vscode.QuickDiffProvider;
  commitTemplate?: string;
  acceptInputCommand?: vscode.Command;
  statusBarCommands?: vscode.Command[];
  readonly groups = new Map<string, FakeSourceControlResourceGroup>();

  readonly rootUri: vscode.Uri | undefined;

  constructor(
    readonly id: string,
    readonly label: string,
    rootUri?: vscode.Uri,
  ) {
    this.rootUri = rootUri;
  }

  createResourceGroup(
    id: string,
    label: string,
  ): FakeSourceControlResourceGroup {
    const group = new FakeSourceControlResourceGroup(id, label);
    this.groups.set(id, group);
    return group;
  }

  dispose(): void {
    for (const group of this.groups.values()) {
      group.dispose();
    }
    this.groups.clear();
  }
}

export class FakeScm {
  readonly sourceControls: FakeSourceControl[] = [];

  readonly createSourceControl = jasmine
    .createSpy('createSourceControl')
    .and.callFake(
      (id: string, label: string, rootUri?: vscode.Uri): FakeSourceControl => {
        const sc = new FakeSourceControl(id, label, rootUri);
        this.sourceControls.push(sc);
        return sc;
      },
    );
}
