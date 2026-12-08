# @license
# Copyright 2026 Google LLC
#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#     http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.

"""Supported VS Code target platforms for cross-platform VSIX packaging.

To add another VS Code target (for example, `linux-armhf` using
`@parcel+watcher-linux-arm-glibc@`, or `alpine-x64` using
`@parcel+watcher-linux-x64-musl@`), add a row to `VSIX_PLATFORMS` below and
add its binary header validator to `TARGET_BINARY_VALIDATORS` in
`tools/bazel/vsix/vsix_contents_test.mjs`. Targets that share an `(os, cpu)`
pair (such as `alpine-x64` and `linux-x64`) also require a distinguishing
Bazel constraint value on their `config_setting` to avoid ambiguous `select()`
matches.
"""

VSIX_PLATFORMS = {
    "linux-x64": {
        "slug": "linux_x64",
        "os": "@platforms//os:linux",
        "cpu": "@platforms//cpu:x86_64",
        "parcel_pkg_prefix": "@parcel+watcher-linux-x64-glibc@",
    },
    "linux-arm64": {
        "slug": "linux_arm64",
        "os": "@platforms//os:linux",
        "cpu": "@platforms//cpu:aarch64",
        "parcel_pkg_prefix": "@parcel+watcher-linux-arm64-glibc@",
    },
    "darwin-x64": {
        "slug": "darwin_x64",
        "os": "@platforms//os:macos",
        "cpu": "@platforms//cpu:x86_64",
        "parcel_pkg_prefix": "@parcel+watcher-darwin-x64@",
    },
    "darwin-arm64": {
        "slug": "darwin_arm64",
        "os": "@platforms//os:macos",
        "cpu": "@platforms//cpu:aarch64",
        "parcel_pkg_prefix": "@parcel+watcher-darwin-arm64@",
    },
    "win32-x64": {
        "slug": "win32_x64",
        "os": "@platforms//os:windows",
        "cpu": "@platforms//cpu:x86_64",
        "parcel_pkg_prefix": "@parcel+watcher-win32-x64@",
    },
    "win32-arm64": {
        "slug": "win32_arm64",
        "os": "@platforms//os:windows",
        "cpu": "@platforms//cpu:aarch64",
        "parcel_pkg_prefix": "@parcel+watcher-win32-arm64@",
    },
}
