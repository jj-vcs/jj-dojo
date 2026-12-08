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

"""Bazel rules and macros for cross-platform VSIX packaging."""

load(
    "@aspect_bazel_lib//lib:copy_file.bzl",
    "COPY_FILE_TOOLCHAINS",
    "copy_file_action",
)
load("@aspect_bazel_lib//lib:copy_to_directory.bzl", "copy_to_directory")
load("@npm//:@vscode/vsce/package_json.bzl", vsce_bin = "bin")

def _target_platform_transition_impl(_settings, attr):
    return {"//command_line_option:platforms": str(attr.target_platform)}

_target_platform_transition = transition(
    implementation = _target_platform_transition_impl,
    inputs = [],
    outputs = ["//command_line_option:platforms"],
)

def _extract_parcel_watcher_node_impl(ctx):
    # Outgoing transitions wrap the target in a 1-element list.
    watcher_pkg = ctx.attr.watcher_pkg[0]
    prefix = ctx.attr.parcel_pkg_prefix
    runfile_dirs = [
        f
        for f in watcher_pkg[DefaultInfo].default_runfiles.files.to_list()
        if f.is_directory
    ]
    matched = [f for f in runfile_dirs if prefix in f.path]
    if len(matched) == 0:
        fail(
            "Expected 1 @parcel/watcher prebuild directory matching '%s' for platform %s, found 0. Available runfile directories: %s" % (
                prefix,
                ctx.attr.target_platform,
                [f.path for f in runfile_dirs],
            ),
        )
    if len(matched) > 1:
        fail(
            "Expected 1 @parcel/watcher prebuild directory matching '%s' for platform %s, found %d: %s" % (
                prefix,
                ctx.attr.target_platform,
                len(matched),
                [f.path for f in matched],
            ),
        )

    out = ctx.outputs.out
    copy_file_action(ctx, matched[0], out, dir_path = "watcher.node")
    return [DefaultInfo(files = depset([out]))]

extract_parcel_watcher_node = rule(
    implementation = _extract_parcel_watcher_node_impl,
    attrs = {
        "watcher_pkg": attr.label(
            mandatory = True,
            cfg = _target_platform_transition,
            doc = "The //:node_modules/@parcel/watcher target to transition and extract from.",
        ),
        "target_platform": attr.label(
            mandatory = True,
            doc = "Bazel platform() target for the desired VSIX target OS/CPU.",
        ),
        "parcel_pkg_prefix": attr.string(
            mandatory = True,
            doc = "Substring matching the extracted @parcel/watcher prebuild TreeArtifact directory.",
        ),
        "out": attr.output(
            mandatory = True,
            doc = "Output path for the extracted watcher.node binary.",
        ),
        "_allowlist_function_transition": attr.label(
            default = "@bazel_tools//tools/allowlists/function_transition_allowlist",
        ),
    },
    toolchains = COPY_FILE_TOOLCHAINS,
    doc = "Extracts a target platform's @parcel/watcher watcher.node prebuild via a Bazel platform transition.",
)

def vsix_package(
        name,
        srcs,
        target,
        slug,
        out,
        visibility = None):
    """Stages extension runtime artifacts and builds a deterministic target-platform VSIX.

    Must be invoked from the root Bazel package (`//`) so relative `chdir` and
    `--out` paths resolve cleanly to root `bazel-bin/`.

    Args:
        name: Target name for the generated VSIX (e.g. `vsix_linux_x64`).
        srcs: Runtime files and targets to stage (excluding `watcher.node`).
        target: VS Code Marketplace `--target` string (e.g. `linux-x64`).
        slug: Bazel-safe platform slug (e.g. `linux_x64`), matching
            `//tools/bazel/vsix:watcher_node_<slug>`.
        out: Output `.vsix` filename (e.g. `jj-dojo-linux-x64.vsix`).
        visibility: Optional Bazel visibility for the VSIX target.
    """
    if native.package_name() != "":
        fail("vsix_package must be invoked from the root Bazel package (got '%s')." % native.package_name())

    watcher_node = "//tools/bazel/vsix:watcher_node_" + slug
    stage_name = "_" + name + "_stage"
    copy_to_directory(
        name = stage_name,
        srcs = srcs + [watcher_node],
        root_paths = ["."],
        exclude_srcs_patterns = ["**/*.map"],
        replace_prefixes = {
            "tools/bazel/vsix/watcher/" + slug + "/watcher.node": "dist/watcher.node",
        },
    )

    # Pin both SOURCE_DATE_EPOCH (>= 1980-01-01 to avoid DOS year underflow in
    # yazl) and TZ=UTC (yazl uses local-timezone date getters) for byte-identical
    # reproducible VSIX archives across developer workstations and CI runners.
    vsce_bin.vsce(
        name = name,
        srcs = [":" + stage_name],
        outs = [out],
        args = [
            "package",
            "--target",
            target,
            "--allow-missing-repository",
            "--no-dependencies",
            "--out",
            "../" + out,
        ],
        chdir = stage_name,
        env = {
            "SOURCE_DATE_EPOCH": "1704067200",
            "TZ": "UTC",
        },
        visibility = visibility,
    )
