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
import {logAndShowInternalError} from '../../logging/logging';
import {ResourceState} from '../working_copy/resource_state';

/** Command runner for `jj.openFile`. */
export async function run(args: unknown[]): Promise<void> {
  if (args.length !== 1 || !(args[0] instanceof ResourceState)) {
    throw logAndShowInternalError(
      'jj.openFile must be called with exactly one ResourceState argument.',
    );
  }
  const resourceState = args[0];
  await vscode.commands.executeCommand<void>(
    'vscode.open',
    resourceState.resourceUri,
  );
}
