<div class="title-block" style="text-align: center;" align="center">

# Jujutsu Dojo

</div>

`jj-dojo` is a Google developed VS Code extension for the
[Jujutsu version control system](https://github.com/jj-vcs/jj)

## About the Project

Google internally has developed a VS Code extension that supports the Jujutsu version control system. It is used by thousands of engineers internally. We are currently in the process of open-sourcing the project to make it
available to the wider Jujutsu community.

## Releases

This project is still in its very early days. There's nothing useful to release yet.

## Contribution Policy

Since the main task now is to migrate code from internal, only Google devs with access to internal source code are welcomed at this time. If you are interested in helping, please contact kevincliao@google.com. We plan to open the project to community contributions in the future once the migration is complete.

## Development

To build, test, and package the extension locally with Bazel:

- **Build extension:** `bazel build //:extension` (or `npm run build`)
- **Package host VSIX:** `bazel build //:vsix` (or `npm run package`) &rarr; outputs `bazel-bin/jj-dojo.vsix`
- **Package all target VSIXes:** `bazel build //:vsix_all` (or `bazel build //:vsix_<slug>` for `linux_x64`, `linux_arm64`, `darwin_x64`, `darwin_arm64`, `win32_x64`, `win32_arm64`)
- **Run tests:** `bazel test //...` (or `npm test`)

## Disclaimer

This project is developed and maintained by Google, but isn't necessarily sanctioned by the Jujutsu (`jj`) project.
