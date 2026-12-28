# Manifests and releases

- `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json` stay valid: run `claude plugin validate .` after
  any change to them or to the folder layout.
- Plumb ships to three coding agents from this one folder, each through its own manifest: Claude Code
  (`.claude-plugin/`), Codex (`.codex-plugin/plugin.json`, listed by `.agents/plugins/marketplace.json`),
  and Antigravity (`.antigravity-plugin/plugin.json`; check it with `agy plugin validate .`). Gemini CLI is not a
  target (owner decision, 2026-12-09): its documentation says Antigravity replaced it. The skills are one shared copy: nothing in `skills/` names a tool, path
  or variable that only one agent has without saying what the others do.
- The reviewer lives in `claude-code/agents/`, not in `agents/`: an agent file names its tools, tool names differ
  per coding agent, and Antigravity refuses to start an agent whose tools it does not know. Only the Claude manifest
  points at it; elsewhere the skill hands its text to a read-only subagent. No `agents/` folder exists at the root.
- The plugin's name and the marketplace's name are both `plumb`. Users install it as `plumb@plumb`, so renaming either
  breaks every install.
- The version is semantic versioning and is the same in all three manifests; `tests/manifests.test.mjs` fails when
  they differ. Installed copies update only when it changes, so
  every release bumps it:
  - patch: wording fixes that do not change what a skill does
  - minor: a new skill or command, or a skill that does more
  - major: a breaking change, which here means a renamed or removed skill or command, or a change to the name, place
    or format of the files the plugin keeps in users' projects: the design file, and since 0.5.0 the comment files,
    `.plumb/comments/<screen>.json` in format 1 (a new optional field, such as `moment` in 0.9.0, is not a change of
    format, since an earlier version ignores it). The rest of `.plumb/` is working state and may change
- The skills are `design`, `setup` and `remote-share`; in Claude Code each is also a command (`/plumb:remote-share`).
- A release is a commit on `main` that bumps the version, tagged `v<version>`, with a line in `CHANGELOG.md`.
- The plugin bundles no dependencies and runs no install step of its own. What it uses from the user's machine
  (Node, a browser, the GitHub CLI, the tunnel program `cloudflared`, Cloudflare's program `cf`) and from their coding agent's setup (a browser
  tool, a documentation or search tool, Superpowers) is checked by `plumb:setup`, which installs what is missing
  together with the user, one item at a time and only on their yes (owner decision, 2026-12-08). A skill never leaves
  the user with a bare error, and never installs anything silently. Every such item stays optional: the skill says
  what it does instead.
- Hooks and scripts are plain Node modules (`.mjs`) using only Node's built-in modules, so nothing is installed.
  They need Node 20 or newer on the user's machine; the skills work without it.
- Every pull request that changes what the plugin ships (skills, agents, hooks, scripts, manifests) raises the
  version in every manifest and adds its changelog line: an installed plugin is updated only when the version
  changes.
- `skills/design/techniques.md` and `skills/design/stack.md` are reviewed at least once a month: every kind and
  platform feature they name is looked up again (current browser support, current recommended usage, anything new
  worth adding, anything superseded), the text is corrected, and the "Last reviewed" date is set. The workflow
  `.github/workflows/techniques-review.yml` opens an issue for it on the first of each month. A review with no
  changes still updates the date. A correction is a patch release; a new kind of technique is a minor one.
- The plugin collects nothing and sends nothing, with one exception (owner decision, 2026-12-24): a design is served
  to other people when, and only while, the user has asked Plumb to share it, through a tunnel program the user
  installed or on the user's own Cloudflare account (owner decision, 2026-12-26), after being told what that means. A feedback issue is the user's own post: it goes out from their GitHub
  account, once they have approved its exact text. `README.md` says the same; the two change together.
- What the plugin keeps (the design file, the designs, `.plumb/`) is in the user's project. Outside it there are four
  things: the screenshots, which go to the folder the agent names; the browser profile `scripts/screenshot.mjs` makes in
  the system's temporary folder, which it deletes afterwards but may leave there when Windows still holds it; the
  preview server, a process that goes on after the session until it is stopped or idle for 12 hours (`hooks.md`); and, when
  the user asked for it, a hosted preview on their Cloudflare account, which `unhost` removes and which deletes its own
  content at its end date.
