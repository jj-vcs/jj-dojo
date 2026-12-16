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
import {Logger} from '../../logging/logger';
import {removeGlobalLogger, setGlobalLogger} from '../../logging/logging';
import {installVscode} from '../../testing/install_vscode';
import {
  excludeParentInWorkingCopyDiffs,
  includeParentInWorkingCopyDiffs,
  toggleParentInWorkingCopyDiffs,
} from './toggle_parent_in_working_copy_diffs';

describe('toggle_parent_in_working_copy_diffs', () => {
  let logger: jasmine.SpyObj<Logger>;

  beforeEach(() => {
    installVscode();
    logger = jasmine.createSpyObj<Logger>('Logger', ['info', 'error']);
    setGlobalLogger(logger);
  });

  afterEach(() => {
    removeGlobalLogger();
  });

  it('sets includeParentInWorkingCopyDiffs to true and false', async () => {
    await includeParentInWorkingCopyDiffs();
    expect(
      vscode.workspace
        .getConfiguration('jj')
        .get<boolean | string>('includeParentInWorkingCopyDiffs'),
    ).toBeTrue();

    await excludeParentInWorkingCopyDiffs();
    expect(
      vscode.workspace
        .getConfiguration('jj')
        .get<boolean | string>('includeParentInWorkingCopyDiffs'),
    ).toBeFalse();
  });

  it('toggles from default (undefined) to true, then back to false', async () => {
    await toggleParentInWorkingCopyDiffs();
    expect(
      vscode.workspace
        .getConfiguration('jj')
        .get<boolean | string>('includeParentInWorkingCopyDiffs'),
    ).toBeTrue();

    await toggleParentInWorkingCopyDiffs();
    expect(
      vscode.workspace
        .getConfiguration('jj')
        .get<boolean | string>('includeParentInWorkingCopyDiffs'),
    ).toBeFalse();
  });

  it('throws an error when the setting is auto', async () => {
    await vscode.workspace
      .getConfiguration('jj')
      .update('includeParentInWorkingCopyDiffs', 'auto');

    await expectAsync(toggleParentInWorkingCopyDiffs()).toBeRejectedWithError(
      /auto/,
    );
    expect(
      vscode.workspace
        .getConfiguration('jj')
        .get<boolean | string>('includeParentInWorkingCopyDiffs'),
    ).toBe('auto');
  });
});
