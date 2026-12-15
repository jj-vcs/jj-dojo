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
import {
  FileSystemWatcher,
  SnapshotDelta,
} from '../../file_system_watcher/file_system_watcher';

export class FakeFileSystemWatcher implements FileSystemWatcher {
  snapshotNumber = 1;
  private readonly listeners = new Set<
    (delta: SnapshotDelta | undefined) => void
  >();

  subscribe(
    cb: (snapshotDelta: SnapshotDelta | undefined) => void,
  ): vscode.Disposable {
    this.listeners.add(cb);
    return {
      dispose: () => {
        this.listeners.delete(cb);
      },
    };
  }

  getCurrentSnapshotNumber(): number {
    return this.snapshotNumber;
  }

  advanceSnapshotNumber(): number {
    return ++this.snapshotNumber;
  }

  emitDelta(delta: SnapshotDelta | undefined): void {
    if (delta !== undefined) {
      this.snapshotNumber = delta.snapshotNumber;
    }
    for (const cb of this.listeners) {
      cb(delta);
    }
  }
}
