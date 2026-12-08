# Manifests and releases

- `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json` stay valid: run `claude plugin validate .` after
  any change to them or to the folder layout.
- The plugin's name and the marketplace's name are both `plumb`. Users install it as `plumb@plumb`, so renaming either
  breaks every install.
- The version lives in `plugin.json` only, as semantic versioning. Installed copies update only when it changes, so
  every release bumps it:
  - patch: wording fixes that do not change what a skill does
  - minor: a new skill or command, or a skill that does more
  - major: a breaking change, which here means a renamed or removed skill or command, or a change to the name, place
    or format of the design file the plugin writes into users' projects
- A release is a commit on `main` that bumps the version, tagged `v<version>`, with a line in `CHANGELOG.md`.
- The plugin ships no dependencies and runs no install step. A skill that needs a tool the user may not have (a
  browser tool for screenshots) detects it and degrades with a clear message.
- Hooks and scripts are plain Node modules (`.mjs`) using only Node's built-in modules, so nothing is installed.
  They need Node 20 or newer on the user's machine; the skills work without it.
- The plugin never collects or sends anything. It reads and writes only inside the user's project.
