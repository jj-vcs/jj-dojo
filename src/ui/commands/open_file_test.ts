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
import {CommitId, ModificationType} from '../../api/api';
import {Logger} from '../../logging/logger';
import {removeGlobalLogger, setGlobalLogger} from '../../logging/logging';
import {fakeCommit} from '../../testing/fakes';
import {fakeVscode, installVscode} from '../../testing/install_vscode';
import {Merge} from '../../utils/merge';
import {ResourceState} from '../working_copy/resource_state';
import {run} from './open_file';

describe('open_file', () => {
  let logger: jasmine.SpyObj<Logger>;
  let executeCommandSpy: jasmine.Spy;

  beforeEach(() => {
    installVscode();
    jasmine.addCustomEqualityTester((a, b) =>
      a instanceof vscode.Uri && b instanceof vscode.Uri
        ? a.toString() === b.toString()
        : undefined,
    );
    fakeVscode().workspace.workspaceFolders = [
      {uri: vscode.Uri.file('/workspace/root'), name: 'root', index: 0},
    ];
    logger = jasmine.createSpyObj<Logger>('Logger', ['info', 'error']);
    setGlobalLogger(logger);

    vscode.commands.registerCommand('vscode.open', () => {});
    executeCommandSpy = spyOn(
      vscode.commands,
      'executeCommand',
    ).and.callThrough();
  });

  afterEach(() => {
    removeGlobalLogger();
  });

  it('opens the resource URI with vscode.open', async () => {
    const resourceState = new ResourceState(
      {
        path: 'dir/file.ts',
        modificationType: ModificationType.MODIFIED,
        mergedFileMetadata: Merge.fromResolved(undefined),
      },
      fakeCommit({id: new CommitId('commit1')}),
    );

    await run([resourceState]);

    expect(executeCommandSpy).toHaveBeenCalledOnceWith(
      'vscode.open',
      resourceState.resourceUri,
    );
  });

  it('rejects when called with invalid arguments', async () => {
    await expectAsync(run([])).toBeRejectedWithError(
      /jj\.openFile must be called with exactly one ResourceState argument\./,
    );
    await expectAsync(run(['not-a-resource-state'])).toBeRejectedWithError(
      /jj\.openFile must be called with exactly one ResourceState argument\./,
    );
  });
});
