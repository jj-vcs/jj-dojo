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

import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module, {createRequire} from 'node:module';
import path from 'node:path';
import process from 'node:process';
import {clearTimeout, setTimeout} from 'node:timers';
import util from 'node:util';

/**
 * Minimal VS Code API stub sufficient to run `activate()` and `deactivate()`
 * on the bundled extension in an isolated Node.js process with zero external
 * `node_modules`.
 */
export function createMockVscode(workspaceRoot) {
  const logs = [];
  const infoWaiters = [];
  const registeredProviders = [];
  const registeredCommands = [];
  const noopDisposable = () => ({dispose() {}});

  const waitForInfoLog = (expectedMsg, timeoutMs = 10000) => {
    if (logs.some(([level, msg]) => level === 'INFO' && msg === expectedMsg)) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const waiter = {expectedMsg, resolve, timer: null};
      waiter.timer = setTimeout(() => {
        const idx = infoWaiters.indexOf(waiter);
        if (idx !== -1) {
          infoWaiters.splice(idx, 1);
        }
        reject(
          new Error(
            `Timed out waiting for INFO log "${expectedMsg}". ` +
              `Observed logs: ${JSON.stringify(logs)}`,
          ),
        );
      }, timeoutMs);
      infoWaiters.push(waiter);
    });
  };

  class EventEmitter {
    constructor() {
      this._listeners = new Set();
      this.event = (listener) => {
        this._listeners.add(listener);
        return {
          dispose: () => {
            this._listeners.delete(listener);
          },
        };
      };
    }

    fire(value) {
      for (const listener of this._listeners) {
        listener(value);
      }
    }

    dispose() {
      this._listeners.clear();
    }
  }

  class ThemeColor {
    constructor(id) {
      this.id = id;
    }
  }

  class Disposable {
    constructor(callOnDispose) {
      this._callOnDispose = callOnDispose;
    }

    dispose() {
      this._callOnDispose?.();
    }

    static from(...disposables) {
      return new Disposable(() => {
        for (const d of disposables) {
          d?.dispose();
        }
      });
    }
  }

  const vscodeMock = {
    Disposable,
    EventEmitter,
    ThemeColor,
    OverviewRulerLane: {
      Left: 1,
      Center: 2,
      Right: 4,
      Full: 7,
    },
    Uri: {
      file(fsPath) {
        return {
          scheme: 'file',
          fsPath,
          path: fsPath,
          toString: () => `file://${fsPath}`,
        };
      },
      joinPath(base, ...segments) {
        const joined = path.join(base.fsPath ?? base.path ?? '', ...segments);
        return vscodeMock.Uri.file(joined);
      },
    },
    window: {
      visibleTextEditors: [],
      createOutputChannel(name) {
        return {
          name,
          info(msg) {
            logs.push(['INFO', msg]);
            for (let i = infoWaiters.length - 1; i >= 0; i--) {
              if (infoWaiters[i].expectedMsg === msg) {
                const [waiter] = infoWaiters.splice(i, 1);
                clearTimeout(waiter.timer);
                waiter.resolve();
              }
            }
          },
          error(msg) {
            logs.push(['ERROR', String(msg)]);
          },
          dispose() {},
        };
      },
      createTextEditorDecorationType() {
        return noopDisposable();
      },
      onDidChangeVisibleTextEditors: noopDisposable,
      registerWebviewViewProvider(viewType) {
        registeredProviders.push(viewType);
        return noopDisposable();
      },
      registerFileDecorationProvider() {
        return noopDisposable();
      },
      showErrorMessage(msg) {
        logs.push(['USER_ERROR', String(msg)]);
        return Promise.resolve(undefined);
      },
    },
    workspace: {
      workspaceFolders: [
        {
          uri: {
            scheme: 'file',
            fsPath: workspaceRoot,
            path: workspaceRoot,
            toString: () => `file://${workspaceRoot}`,
          },
        },
      ],
      onDidChangeTextDocument: noopDisposable,
      onDidChangeConfiguration: noopDisposable,
      getConfiguration() {
        return {
          get: (_key, defaultValue) => defaultValue,
        };
      },
      registerFileSystemProvider(scheme) {
        registeredProviders.push(scheme);
        return noopDisposable();
      },
    },
    languages: {
      registerCodeLensProvider: noopDisposable,
    },
    commands: {
      registerCommand(command) {
        registeredCommands.push(command);
        return noopDisposable();
      },
      executeCommand() {
        return Promise.resolve(undefined);
      },
    },
    scm: {
      createSourceControl(id, label, rootUri) {
        return {
          id,
          label,
          rootUri,
          inputBox: {
            value: '',
            placeholder: '',
            enabled: true,
            visible: true,
          },
          createResourceGroup(groupId, groupLabel) {
            return {
              id: groupId,
              label: groupLabel,
              resourceStates: [],
              dispose() {},
            };
          },
          dispose() {},
        };
      },
    },
  };

  return {
    vscodeMock,
    logs,
    registeredProviders,
    registeredCommands,
    waitForInfoLog,
  };
}

/**
 * Hermetic stub for `node:child_process` so `SubprocessClient` startup probes
 * never invoke host `jj` binaries from `PATH` during smoke tests.
 */
function createMockChildProcess() {
  const stubCommitLine = `${JSON.stringify({
    id: '1111111111111111111111111111111111111111',
    changeId: 'zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz',
    description: '',
    files: [],
    conflictedFiles: [],
    parents: [],
    elidedParents: [],
    hasElidedParent: false,
    active: true,
    createdTime: '0',
    updateTime: '0',
    hasConflict: false,
    hasDiverged: false,
    isImmutable: false,
    shortestChangeId: 'z',
    bookmarks: [],
    changeOffset: 0,
    workingCopies: [],
  })}\n`;
  const getStubStdout = (args) => {
    if (!Array.isArray(args)) {
      return '';
    }
    if (args.includes('op')) {
      return '0000000000000000000000000000000000000000\n';
    }
    if (args.includes('log')) {
      return stubCommitLine;
    }
    return '';
  };

  const execFile = (_command, args, options, callback) => {
    const cb = typeof options === 'function' ? options : callback;
    cb?.(null, getStubStdout(args), '');
  };
  execFile[util.promisify.custom] = async (_command, args) => ({
    stdout: getStubStdout(args),
    stderr: '',
  });
  return {execFile};
}

/**
 * Intercepts explicit module specifiers for the duration of `fn` without
 * altering resolution of any other module.
 */
async function withMockModules(mocks, fn) {
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (Object.hasOwn(mocks, request)) {
      return mocks[request];
    }
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    return await fn();
  } finally {
    Module._load = originalLoad;
  }
}

/**
 * Removes a temporary test directory, ignoring Windows DLL lock errors
 * (`EPERM`/`EBUSY`) from loaded `.node` native addons until process exit
 * (Bazel cleans up `TEST_TMPDIR` after the test process exits).
 */
export function removeTempDirSync(dir) {
  try {
    fs.rmSync(dir, {recursive: true, force: true});
  } catch (err) {
    if (
      process.platform === 'win32' &&
      (err?.code === 'EPERM' || err?.code === 'EBUSY')
    ) {
      return;
    }
    throw err;
  }
}

/**
 * Verifies that no `node_modules` directory exists along any ancestor of `dir`.
 */
export function assertNoAncestorNodeModules(dir) {
  let current = fs.realpathSync.native(dir);
  while (true) {
    assert.equal(
      fs.existsSync(path.join(current, 'node_modules')),
      false,
      `Found unexpected node_modules at ${path.join(current, 'node_modules')}`,
    );
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
}

/**
 * Loads an isolated `extension.js` (with co-located `watcher.node`), activates
 * it against a fresh workspace directory, waits deterministically for
 * `LocalFileSystemWatcher` to complete its native `@parcel/watcher`
 * subscription, deactivates it, and asserts zero error logs throughout the full
 * lifecycle.
 */
export async function verifyExtensionActivation(extensionJsPath, tempBaseDir) {
  const workspaceRoot = fs.mkdtempSync(path.join(tempBaseDir, 'workspace-'));
  const realWorkspaceRoot = fs.realpathSync.native(workspaceRoot);
  const {
    vscodeMock,
    logs,
    registeredProviders,
    registeredCommands,
    waitForInfoLog,
  } = createMockVscode(workspaceRoot);
  const subscriptions = [];
  const context = {
    extensionUri: vscodeMock.Uri.file(
      path.dirname(path.dirname(extensionJsPath)),
    ),
    extension: {
      packageJSON: {
        build: 'smoke-test',
      },
    },
    subscriptions,
  };

  const isolatedRequire = createRequire(extensionJsPath);
  const mocks = {
    vscode: vscodeMock,
    'node:child_process': createMockChildProcess(),
  };

  const resolvedExtensionPath = isolatedRequire.resolve(extensionJsPath);
  await withMockModules(mocks, async () => {
    try {
      const extension = isolatedRequire(resolvedExtensionPath);
      assert.equal(typeof extension.activate, 'function');
      assert.equal(typeof extension.deactivate, 'function');

      try {
        await extension.activate(context);
        assert.ok(
          logs.some(
            ([level, msg]) =>
              level === 'INFO' && msg === 'Extension activated successfully',
          ),
          `Missing activation log in: ${JSON.stringify(logs)}`,
        );
        assert.ok(registeredProviders.includes('jj-commit-graph'));
        assert.ok(
          registeredCommands.includes('jj.mergeConflict.acceptAllSides'),
        );

        // Wait for LocalFileSystemWatcher's async watcher.subscribe() and any
        // ongoing API state requests to settle before deactivating so any
        // startup error surfaces cleanly.
        await waitForInfoLog(
          `LocalFileSystemWatcher watching: ${realWorkspaceRoot}`,
        );
        await extension.TEST_ONLY?.waitForIdle();
      } finally {
        await extension.deactivate();
        for (const subscription of subscriptions.splice(0).reverse()) {
          await subscription?.dispose?.();
        }
      }

      const errorLogs = logs.filter(
        ([level]) => level === 'ERROR' || level === 'USER_ERROR',
      );
      assert.deepEqual(
        errorLogs,
        [],
        `Unexpected errors during activate/deactivate: ${JSON.stringify(errorLogs)}`,
      );
    } finally {
      delete isolatedRequire.cache[resolvedExtensionPath];
    }
  });
}

/**
 * Exercises a live native `@parcel/watcher` subscription (`subscribe` -> write
 * file -> assert OS `create` event -> `unsubscribe`).
 */
export async function verifyLiveWatcherSubscription(subscribeFn, tempBaseDir) {
  const rawWatchDir = fs.mkdtempSync(path.join(tempBaseDir, 'watch-'));
  const watchDir = fs.realpathSync.native(rawWatchDir);
  const expectedFile = path.join(watchDir, 'probe.txt');

  let resolveEvent;
  let rejectEvent;
  const eventPromise = new Promise((resolve, reject) => {
    resolveEvent = resolve;
    rejectEvent = reject;
  });

  const sub = await subscribeFn(watchDir, (err, events) => {
    if (err) {
      rejectEvent(err);
      return;
    }
    if (
      events.some(
        (event) =>
          event.path === expectedFile &&
          (event.type === 'create' || event.type === 'update'),
      )
    ) {
      resolveEvent(events);
    }
  });

  const timeout = setTimeout(() => {
    rejectEvent(
      new Error(`Timed out waiting for native watch event on ${expectedFile}`),
    );
  }, 10000);

  try {
    fs.writeFileSync(expectedFile, 'hello from watcher smoke test\n', 'utf8');
    const events = await eventPromise;
    assert.ok(events.length > 0);
  } finally {
    clearTimeout(timeout);
    await sub.unsubscribe();
  }
}
