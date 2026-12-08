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
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import {
  assertNoAncestorNodeModules,
  removeTempDirSync,
  verifyExtensionActivation,
  verifyLiveWatcherSubscription,
} from './test_helpers.mjs';

const testTmpRoot = fs.mkdtempSync(
  path.join(process.env.TEST_TMPDIR || os.tmpdir(), 'jj-dojo-bundle-smoke-'),
);

try {
  assertNoAncestorNodeModules(testTmpRoot);

  // 1. Copy the bundled extension and host native watcher binary into an
  // isolated directory with zero node_modules anywhere in its ancestor chain.
  const isolatedExtDist = path.join(testTmpRoot, 'ext', 'dist');
  fs.mkdirSync(isolatedExtDist, {recursive: true});

  const srcExtensionJs = path.resolve('dist/extension.js');
  const srcWatcherNode = path.resolve('dist/watcher.node');
  const isolatedExtensionJs = path.join(isolatedExtDist, 'extension.js');
  const isolatedWatcherNode = path.join(isolatedExtDist, 'watcher.node');
  fs.copyFileSync(srcExtensionJs, isolatedExtensionJs);
  fs.copyFileSync(srcWatcherNode, isolatedWatcherNode);

  const extensionSource = fs.readFileSync(isolatedExtensionJs, 'utf8');
  assert.equal(
    extensionSource.includes('detect-libc'),
    false,
    'dist/extension.js must not bundle detect-libc when using parcelWatcherShimPlugin',
  );
  assert.ok(
    extensionSource.includes('./watcher.node'),
    'dist/extension.js must load the co-located ./watcher.node binary',
  );

  await verifyExtensionActivation(isolatedExtensionJs, testTmpRoot);

  // 2. Copy the runtime-dependencies fixture bundle (importing @parcel/watcher,
  // jsonc-parser, and vscode-uri) into a separate isolated directory and verify
  // live native file watching plus pure-JS runtime deps with zero node_modules.
  const isolatedFixtureDir = path.join(testTmpRoot, 'fixture');
  fs.mkdirSync(isolatedFixtureDir, {recursive: true});
  const isolatedFixtureJs = path.join(
    isolatedFixtureDir,
    'watcher_deps_fixture.bundle.js',
  );
  fs.copyFileSync(
    path.resolve('tools/bazel/vsix/watcher_deps_fixture.bundle.js'),
    isolatedFixtureJs,
  );
  fs.copyFileSync(
    srcWatcherNode,
    path.join(isolatedFixtureDir, 'watcher.node'),
  );

  const fixtureSource = fs.readFileSync(isolatedFixtureJs, 'utf8');
  assert.equal(
    fixtureSource.includes('detect-libc'),
    false,
    'fixture bundle must not bundle detect-libc',
  );

  const fixtureRequire = createRequire(isolatedFixtureJs);
  const fixture = fixtureRequire(isolatedFixtureJs);

  assert.deepEqual(
    fixture.parseJsonc('{\n  // comment\n  "iconDefinitions": {"a": 1}\n}'),
    {iconDefinitions: {a: 1}},
  );
  assert.equal(
    fixture.Utils.basename(fixture.URI.file('/tmp/jj-dojo/example.ts')),
    'example.ts',
  );

  await verifyLiveWatcherSubscription(
    (dir, cb) => fixture.watcher.subscribe(dir, cb),
    testTmpRoot,
  );
} finally {
  removeTempDirSync(testTmpRoot);
}
