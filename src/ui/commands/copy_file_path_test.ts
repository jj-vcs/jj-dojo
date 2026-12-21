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
import {run} from './copy_file_path';

describe('copy_file_path', () => {
  let logger: jasmine.SpyObj<Logger>;

  beforeEach(() => {
    installVscode();
    fakeVscode().workspace.workspaceFolders = [
      {uri: vscode.Uri.file('/workspace/root'), name: 'root', index: 0},
    ];
    logger = jasmine.createSpyObj<Logger>('Logger', ['info', 'error']);
    setGlobalLogger(logger);
  });

  afterEach(() => {
    removeGlobalLogger();
  });

  function makeResourceState(path: string): ResourceState {
    return new ResourceState(
      {
        path,
        modificationType: ModificationType.MODIFIED,
        mergedFileMetadata: Merge.fromResolved(undefined),
      },
      fakeCommit({id: new CommitId('commit1')}),
    );
  }

  it('copies the workspace-relative file path to the clipboard', async () => {
    await run([makeResourceState('dir/sub/file.ts')]);

    expect(fakeVscode().env.clipboard.writeText).toHaveBeenCalledOnceWith(
      'dir/sub/file.ts',
    );
  });

  it('applies optional path transform before copying', async () => {
    await run([makeResourceState('google3/dir/file.ts')], (p) =>
      p.startsWith('google3/') ? p.slice('google3/'.length) : p,
    );

    expect(fakeVscode().env.clipboard.writeText).toHaveBeenCalledOnceWith(
      'dir/file.ts',
    );
  });

  it('logs and swallows clipboard write failures', async () => {
    fakeVscode().env.clipboard.writeText.and.rejectWith(
      new Error('clipboard unavailable'),
    );

    await expectAsync(run([makeResourceState('dir/file.ts')])).toBeResolved();
    expect(logger.error).toHaveBeenCalled();
  });

  it('rejects when called without a ResourceState', async () => {
    await expectAsync(run([])).toBeRejectedWithError(
      /jj\.copyFilePath must be called with a ResourceState argument\./,
    );
  });
});
