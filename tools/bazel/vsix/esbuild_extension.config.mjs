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

import path from 'node:path';
import process from 'node:process';

/**
 * Replaces `@parcel/watcher`'s runtime dynamic prebuild loader (`index.js`,
 * which depends on `detect-libc` and probes `node_modules/@parcel/watcher-*`
 * up the directory tree) with a direct load of the co-located `./watcher.node`
 * packaged alongside `dist/extension.js`.
 *
 * This avoids ancestor `node_modules` ABI shadowing on end-user machines,
 * drops `detect-libc` from the extension bundle, and keeps `watcher.node`
 * external via `external = ["*.node"]` on the Bazel `esbuild` target.
 */
const parcelWatcherShimPlugin = {
  name: 'parcel-watcher-shim',
  setup(build) {
    const workingDir = build.initialOptions.absWorkingDir || process.cwd();

    build.onResolve({filter: /^@parcel\/watcher$/}, async (args) => {
      const resolved = await build.resolve('@parcel/watcher/wrapper', {
        kind: 'require-call',
        resolveDir: args.resolveDir,
      });
      if (resolved.errors.length > 0) {
        return {errors: resolved.errors};
      }
      // Key the virtual module on the working-directory-relative path to the
      // resolved wrapper so distinct copies under hoist=false do not collide
      // while avoiding leaking host/sandbox absolute paths into the bundle.
      const relativeWrapperPath = path
        .relative(workingDir, resolved.path)
        .replaceAll('\\', '/');
      return {
        path: relativeWrapperPath,
        namespace: 'parcel-watcher-shim',
      };
    });

    build.onLoad({filter: /.*/, namespace: 'parcel-watcher-shim'}, (args) => {
      const absWrapperPath = path.resolve(workingDir, args.path);
      return {
        contents:
          `const {createWrapper} = require(${JSON.stringify(
            './' + path.basename(absWrapperPath),
          )});\n` +
          "module.exports = createWrapper(require('./watcher.node'));\n",
        loader: 'js',
        resolveDir: path.dirname(absWrapperPath),
      };
    });
  },
};

/**
 * Redirects specific UMD packages (`jsonc-parser`, `vscode-uri`) to their
 * static ESM entrypoints instead of changing `mainFields` globally under
 * `platform: 'node'`. `jsonc-parser`'s `"main"` (`lib/umd/main.js`) wraps
 * relative `require('./impl/format')` calls in a UMD factory that esbuild
 * cannot statically bundle.
 */
const umdToEsmPlugin = {
  name: 'umd-to-esm',
  setup(build) {
    build.onResolve({filter: /^jsonc-parser$/}, (args) =>
      build.resolve('jsonc-parser/lib/esm/main.js', {
        kind: 'import-statement',
        resolveDir: args.resolveDir,
      }),
    );

    build.onResolve({filter: /^vscode-uri$/}, (args) => {
      if (args.pluginData?.skipUmdToEsm) {
        return null;
      }
      return build.resolve('vscode-uri', {
        kind: 'import-statement',
        resolveDir: args.resolveDir,
        pluginData: {skipUmdToEsm: true},
      });
    });
  },
};

export default {
  plugins: [parcelWatcherShimPlugin, umdToEsmPlugin],
};
