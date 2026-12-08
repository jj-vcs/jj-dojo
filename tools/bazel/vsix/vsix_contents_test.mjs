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
import {Buffer} from 'node:buffer';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import zlib from 'node:zlib';
import {
  assertNoAncestorNodeModules,
  removeTempDirSync,
  verifyExtensionActivation,
  verifyLiveWatcherSubscription,
} from './test_helpers.mjs';

const MAX_VSIX_BYTES = 5 * 1024 * 1024;

// DOS time/date for SOURCE_DATE_EPOCH=1704067200 (2024-01-01 00:00:00 UTC).
const EXPECTED_DOS_TIME = 0x0000;
const EXPECTED_DOS_DATE = 0x5821;

const EXPECTED_VSIX_ENTRIES = [
  '[Content_Types].xml',
  'extension.vsixmanifest',
  'extension/LICENSE.txt',
  'extension/dist/extension.js',
  'extension/dist/watcher.node',
  'extension/package.json',
  'extension/readme.md',
  'extension/src/ui/commit_graph/codicon.css',
  'extension/src/ui/commit_graph/codicon.ttf',
  'extension/src/ui/commit_graph/components/_jj_graph_base_styles.css',
  'extension/src/ui/commit_graph/webview_module.bundle.js',
];

const TARGET_BINARY_VALIDATORS = {
  'linux-x64': (buf) => {
    assert.equal(
      buf.subarray(0, 6).toString('hex'),
      '7f454c460201',
      'Expected 64-bit little-endian ELF',
    );
    assert.equal(buf.readUInt16LE(18), 0x003e, 'Expected EM_X86_64 ELF');
  },
  'linux-arm64': (buf) => {
    assert.equal(
      buf.subarray(0, 6).toString('hex'),
      '7f454c460201',
      'Expected 64-bit little-endian ELF',
    );
    assert.equal(buf.readUInt16LE(18), 0x00b7, 'Expected EM_AARCH64 ELF');
  },
  'darwin-x64': (buf) => {
    assert.equal(
      buf.readUInt32LE(0),
      0xfeedfacf,
      'Expected 64-bit little-endian Mach-O',
    );
    assert.equal(
      buf.readUInt32LE(4),
      0x01000007,
      'Expected CPU_TYPE_X86_64 Mach-O',
    );
  },
  'darwin-arm64': (buf) => {
    assert.equal(
      buf.readUInt32LE(0),
      0xfeedfacf,
      'Expected 64-bit little-endian Mach-O',
    );
    assert.equal(
      buf.readUInt32LE(4),
      0x0100000c,
      'Expected CPU_TYPE_ARM64 Mach-O',
    );
  },
  'win32-x64': (buf) => {
    assert.equal(
      buf.subarray(0, 2).toString('ascii'),
      'MZ',
      'Expected PE MZ header',
    );
    const peOffset = buf.readUInt32LE(0x3c);
    assert.equal(
      buf.subarray(peOffset, peOffset + 4).toString('ascii'),
      'PE\0\0',
      'Expected PE signature',
    );
    assert.equal(
      buf.readUInt16LE(peOffset + 4),
      0x8664,
      'Expected IMAGE_FILE_MACHINE_AMD64',
    );
  },
  'win32-arm64': (buf) => {
    assert.equal(
      buf.subarray(0, 2).toString('ascii'),
      'MZ',
      'Expected PE MZ header',
    );
    const peOffset = buf.readUInt32LE(0x3c);
    assert.equal(
      buf.subarray(peOffset, peOffset + 4).toString('ascii'),
      'PE\0\0',
      'Expected PE signature',
    );
    assert.equal(
      buf.readUInt16LE(peOffset + 4),
      0xaa64,
      'Expected IMAGE_FILE_MACHINE_ARM64',
    );
  },
};

/**
 * Minimal ZIP central-directory reader supporting STORE (0) and DEFLATE (8).
 */
function readZipEntries(zipPath) {
  const buf = fs.readFileSync(zipPath);
  const minEocdOffset = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minEocdOffset; i--) {
    if (
      buf.readUInt32LE(i) === 0x06054b50 &&
      buf.readUInt16LE(i + 20) === buf.length - (i + 22)
    ) {
      eocdOffset = i;
      break;
    }
  }
  assert.notEqual(eocdOffset, -1, `ZIP EOCD signature not found in ${zipPath}`);

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const entries = new Map();

  let cursor = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    assert.equal(
      buf.readUInt32LE(cursor),
      0x02014b50,
      `Invalid central directory header at ${cursor}`,
    );
    const compressionMethod = buf.readUInt16LE(cursor + 10);
    const dosTime = buf.readUInt16LE(cursor + 12);
    const dosDate = buf.readUInt16LE(cursor + 14);
    const expectedCrc32 = buf.readUInt32LE(cursor + 16);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);
    const name = buf
      .subarray(cursor + 46, cursor + 46 + nameLen)
      .toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    assert.equal(
      entries.has(name),
      false,
      `Duplicate ZIP entry "${name}" in ${zipPath}`,
    );
    assert.equal(
      dosTime,
      EXPECTED_DOS_TIME,
      `Non-deterministic DOS time 0x${dosTime.toString(16)} for ${name} in ${zipPath}`,
    );
    assert.equal(
      dosDate,
      EXPECTED_DOS_DATE,
      `Non-deterministic DOS date 0x${dosDate.toString(16)} for ${name} in ${zipPath}`,
    );

    assert.equal(
      buf.readUInt32LE(localHeaderOffset),
      0x04034b50,
      `Invalid local header for ${name}`,
    );
    const localDosTime = buf.readUInt16LE(localHeaderOffset + 10);
    const localDosDate = buf.readUInt16LE(localHeaderOffset + 12);
    assert.equal(
      localDosTime,
      EXPECTED_DOS_TIME,
      `Non-deterministic local DOS time 0x${localDosTime.toString(16)} for ${name} in ${zipPath}`,
    );
    assert.equal(
      localDosDate,
      EXPECTED_DOS_DATE,
      `Non-deterministic local DOS date 0x${localDosDate.toString(16)} for ${name} in ${zipPath}`,
    );
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawData = buf.subarray(dataStart, dataStart + compressedSize);

    let data;
    if (compressionMethod === 0) {
      data = Buffer.from(rawData);
    } else if (compressionMethod === 8) {
      data = zlib.inflateRawSync(rawData);
    } else {
      throw new Error(
        `Unsupported ZIP compression method ${compressionMethod} for ${name}`,
      );
    }
    assert.equal(
      data.length,
      uncompressedSize,
      `Uncompressed size mismatch for ${name}`,
    );
    assert.equal(
      zlib.crc32(data),
      expectedCrc32,
      `CRC-32 mismatch for ${name} in ${zipPath}`,
    );
    entries.set(name, data);
  }

  return entries;
}

function validateVsixArchive(vsixPath, expectedTarget) {
  const stat = fs.statSync(vsixPath);
  assert.ok(stat.size > 0, `${vsixPath} must not be empty`);
  assert.ok(
    stat.size < MAX_VSIX_BYTES,
    `${vsixPath} size ${stat.size} exceeds ${MAX_VSIX_BYTES} bytes`,
  );

  const entries = readZipEntries(vsixPath);
  const sortedNames = [...entries.keys()].sort();
  assert.deepEqual(
    sortedNames,
    EXPECTED_VSIX_ENTRIES,
    `Unexpected VSIX file layout in ${vsixPath}`,
  );

  for (const name of sortedNames) {
    assert.equal(
      name.includes('node_modules/'),
      false,
      `Leaked node_modules entry: ${name}`,
    );
    assert.equal(name.endsWith('.ts'), false, `Leaked TS source: ${name}`);
    assert.equal(name.endsWith('.map'), false, `Leaked sourcemap: ${name}`);
  }

  const manifestXml = entries.get('extension.vsixmanifest').toString('utf8');
  assert.ok(
    manifestXml.includes(`TargetPlatform="${expectedTarget}"`),
    `Missing TargetPlatform="${expectedTarget}" in ${vsixPath} manifest`,
  );

  const pkgJson = JSON.parse(
    entries.get('extension/package.json').toString('utf8'),
  );
  assert.equal(pkgJson.main, './dist/extension.js');

  const extensionBundle = entries
    .get('extension/dist/extension.js')
    .toString('utf8');
  assert.equal(
    extensionBundle.includes('detect-libc'),
    false,
    `Unexpected detect-libc reference in ${vsixPath} extension/dist/extension.js`,
  );

  const watcherNode = entries.get('extension/dist/watcher.node');
  TARGET_BINARY_VALIDATORS[expectedTarget](watcherNode);

  return entries;
}

// 1. Validate all cross-platform VSIX archives produced by //:vsix_all and
// ensure no new VSIX_PLATFORMS entry is silently skipped here.
const discoveredTargets = fs
  .readdirSync(process.cwd())
  .filter((name) => name.startsWith('jj-dojo-') && name.endsWith('.vsix'))
  .map((name) => name.slice('jj-dojo-'.length, -'.vsix'.length))
  .sort();
const expectedTargets = Object.keys(TARGET_BINARY_VALIDATORS).sort();
assert.deepEqual(
  discoveredTargets,
  expectedTargets,
  'Discovered //:vsix_all targets must match TARGET_BINARY_VALIDATORS',
);

for (const target of expectedTargets) {
  const vsixPath = path.resolve(`jj-dojo-${target}.vsix`);
  validateVsixArchive(vsixPath, target);
}

// 2. Validate host //:vsix (`jj-dojo.vsix`) is byte-identical to its matching
// target VSIX and passes an isolated unpacked activation + live watcher test.
const hostTarget = `${process.platform}-${process.arch}`;
assert.ok(
  hostTarget in TARGET_BINARY_VALIDATORS,
  `Unsupported test host target: ${hostTarget}`,
);
const hostVsixPath = path.resolve('jj-dojo.vsix');
const targetVsixPath = path.resolve(`jj-dojo-${hostTarget}.vsix`);
assert.equal(
  Buffer.compare(
    fs.readFileSync(hostVsixPath),
    fs.readFileSync(targetVsixPath),
  ),
  0,
  `Expected ${hostVsixPath} to be byte-identical to ${targetVsixPath}`,
);
const hostEntries = validateVsixArchive(hostVsixPath, hostTarget);

const testTmpRoot = fs.mkdtempSync(
  path.join(process.env.TEST_TMPDIR || os.tmpdir(), 'jj-dojo-vsix-unpack-'),
);

try {
  assertNoAncestorNodeModules(testTmpRoot);

  const unpackDir = path.join(testTmpRoot, 'unpacked');
  for (const [entryPath, data] of hostEntries.entries()) {
    const destPath = path.join(unpackDir, entryPath);
    fs.mkdirSync(path.dirname(destPath), {recursive: true});
    fs.writeFileSync(destPath, data);
  }

  const unpackedExtensionJs = path.join(
    unpackDir,
    'extension',
    'dist',
    'extension.js',
  );
  const unpackedWatcherNode = path.join(
    unpackDir,
    'extension',
    'dist',
    'watcher.node',
  );

  await verifyExtensionActivation(unpackedExtensionJs, testTmpRoot);

  // Also load the unpacked native addon directly via createRequire and assert
  // a live OS filesystem create event fires and unsubscribes cleanly.
  const nativeRequire = createRequire(unpackedExtensionJs);
  const nativeBinding = nativeRequire(unpackedWatcherNode);
  await verifyLiveWatcherSubscription(async (dir, cb) => {
    await nativeBinding.subscribe(dir, cb, {});
    return {
      unsubscribe: () => nativeBinding.unsubscribe(dir, cb, {}),
    };
  }, testTmpRoot);
} finally {
  removeTempDirSync(testTmpRoot);
}
