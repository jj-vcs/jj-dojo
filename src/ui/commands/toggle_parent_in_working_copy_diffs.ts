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
import {logAndShowUserError} from '../../logging/logging';

/**
 * Sets `jj.includeParentInWorkingCopyDiffs` to `true`.
 */
export async function includeParentInWorkingCopyDiffs(): Promise<void> {
  try {
    const config = vscode.workspace.getConfiguration('jj');
    await config.update('includeParentInWorkingCopyDiffs', true);
  } catch (e: unknown) {
    throw logAndShowUserError(`Failed to change settings: ${e}`);
  }
}

/**
 * Sets `jj.includeParentInWorkingCopyDiffs` to `false`.
 */
export async function excludeParentInWorkingCopyDiffs(): Promise<void> {
  try {
    const config = vscode.workspace.getConfiguration('jj');
    await config.update('includeParentInWorkingCopyDiffs', false);
  } catch (e: unknown) {
    throw logAndShowUserError(`Failed to change settings: ${e}`);
  }
}

/**
 * Toggles `jj.includeParentInWorkingCopyDiffs` between `true` and `false`.
 * Throws an error if the setting is `'auto'`.
 */
export async function toggleParentInWorkingCopyDiffs(): Promise<void> {
  const config = vscode.workspace.getConfiguration('jj');
  const currentValue = config.get<boolean | string>(
    'includeParentInWorkingCopyDiffs',
    false,
  );
  if (currentValue === 'auto') {
    throw logAndShowUserError(
      'Cannot toggle jj.includeParentInWorkingCopyDiffs when set to "auto"',
    );
  }
  await config.update('includeParentInWorkingCopyDiffs', !currentValue);
}
