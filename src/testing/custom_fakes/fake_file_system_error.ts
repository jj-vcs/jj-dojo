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

/** Fake implementation of `vscode.FileSystemError` for unit tests. */
export class FakeFileSystemError
  extends Error
  implements vscode.FileSystemError
{
  readonly code: string;

  constructor(messageOrUri?: string | vscode.Uri, code = 'Unknown') {
    super(
      typeof messageOrUri === 'string'
        ? messageOrUri
        : (messageOrUri?.toString() ?? code),
    );
    this.name = 'FileSystemError';
    this.code = code;
  }

  static FileNotFound(messageOrUri?: string | vscode.Uri): FakeFileSystemError {
    return new FakeFileSystemError(messageOrUri, 'FileNotFound');
  }

  static FileExists(messageOrUri?: string | vscode.Uri): FakeFileSystemError {
    return new FakeFileSystemError(messageOrUri, 'FileExists');
  }

  static FileNotADirectory(
    messageOrUri?: string | vscode.Uri,
  ): FakeFileSystemError {
    return new FakeFileSystemError(messageOrUri, 'FileNotADirectory');
  }

  static FileIsADirectory(
    messageOrUri?: string | vscode.Uri,
  ): FakeFileSystemError {
    return new FakeFileSystemError(messageOrUri, 'FileIsADirectory');
  }

  static NoPermissions(
    messageOrUri?: string | vscode.Uri,
  ): FakeFileSystemError {
    return new FakeFileSystemError(messageOrUri, 'NoPermissions');
  }

  static Unavailable(messageOrUri?: string | vscode.Uri): FakeFileSystemError {
    return new FakeFileSystemError(messageOrUri, 'Unavailable');
  }
}
