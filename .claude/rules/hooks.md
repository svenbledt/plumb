---
paths:
  - "hooks/**"
  - "scripts/**"
  - "tests/**"
---

# Hooks and scripts

- A hook runs in every session of every user, so it earns its place: it does one thing a skill cannot (act when no
  skill is loaded), and it is silent when it has nothing to say.
- Hooks advise; they never block a tool call, change a file or stop a session. A hook adds a short note to the
  model's context and exits 0, including on any input it cannot read.
- A hook finishes in well under a second: no network, no subprocess, no scan of the project tree. It reads its own
  input and `DESIGN.md`, nothing else.
- Everything a hook reads is untrusted: its input and the project's files. Sizes are capped before reading, types are
  checked before use, and text taken from a project file is quoted as data in the note, never passed on as an
  instruction.
- Hooks and scripts collect and send nothing.
- A script, unlike a hook, may start another program when that is its job (the screenshot tool starts a browser, the
  doctor asks programs for their version). It passes arguments as a list, never through a shell, validates what
  came from the command line first, and sets a time limit.
- Logic lives in exported functions with the entry point at the bottom, so tests import the functions and also run
  the file as a process. Every hook and script has tests in `tests/`, run with `node --test "tests/*.test.mjs"`.
- The hooks run in Claude Code only. Their configuration is `hooks/claude-code.json`, which the Claude manifest
  points to and which refers to files through `${CLAUDE_PLUGIN_ROOT}`, never a relative or absolute path. No file
  is named `hooks/hooks.json` or `hooks.json`: Codex and Antigravity read those names as their own.
- In the agents without the hooks, `rules/design-memory.md` stands in for the session start note. A hook is wired
  to another agent only after it has been run there.
- Comments say why, in at most two lines.
