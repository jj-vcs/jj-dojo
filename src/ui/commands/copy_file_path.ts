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
import {JjError} from '../../error/error';
import {logAndShowInternalError, logError} from '../../logging/logging';
import {ResourceState} from '../working_copy/resource_state';

/** Command runner for `jj.copyFilePath`. */
export async function run(
  args: unknown[],
  transformPath?: (path: string) => string,
): Promise<void> {
  if (args.length < 1 || !(args[0] instanceof ResourceState)) {
    throw logAndShowInternalError(
      'jj.copyFilePath must be called with a ResourceState argument.',
    );
  }
  const resourceState = args[0];
  let filePath = vscode.workspace.asRelativePath(
    resourceState.resourceUri,
    false,
  );
  if (transformPath) {
    filePath = transformPath(filePath);
  }

  try {
    await vscode.env.clipboard.writeText(filePath);
  } catch (error: unknown) {
    logError(
      JjError.from(error).addPrefix(`Copy file path failed ${filePath}`),
    );
  }
}
