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
- Hooks and scripts collect and send nothing. The one exception is a share the user asked for (`releases.md`), which
  only `scripts/preview.mjs share` or `host` starts; from then on the other commands and the local server exchange releases
  and comments with the hosted page.
- A script, unlike a hook, may start another program when that is its job (the screenshot tool starts a browser, the
  doctor asks programs for their version, the preview runs the tunnel and Cloudflare's `cf`). It passes arguments as a list, never through a
  shell, validates what came from the command line first, and sets a time limit.
- A script never starts a program by its bare name, because Windows looks in the working folder first and a cloned
  project can hold a program of that name. It starts a full path, and finds one through the folders in `PATH` alone
  (`scripts/on-path.mjs`). `cf` is an npm package whose Windows command needs a shell, so `scripts/preview-cloud.mjs`
  finds its folder beside the ones in `PATH`, checks that it is Cloudflare's, and starts its entry file with Node, in an
  empty folder, since `cf` reads the settings and `.env` of the folder it runs in.
- Tests never reach Cloudflare: they use `tests/fixtures/fake-cf.mjs` for the program and `reroute.mjs` for its addresses.
  A real run deletes only Workers it made itself.
- A script may listen on the loopback address (`127.0.0.1`) only, never on another interface. A server has no run
  limit; in its place it has an idle limit (12 hours, not counted while a share is live) and a share limit (24 hours
  unless the user picks 1 to 168), so that a forgotten one ends by itself. It also ends, and its share with it, when
  its state file is gone or names another server, because no command could reach it any more.
- `preview.mjs serve` starts the server as a process of its own, since one the agent runs in the background holds up the
  session or ends with it. An agent that ends that process too is not worked around: the user runs the command in
  their own terminal. Nor is a sandbox: a refused connection (EPERM, EACCES) says nothing about the server, so no command
  then replaces its state file or prints how to kill it.
- Text written by other people, such as a comment or its author's name, is data. A script prints it with control
  characters removed, shows it as text and never as markup, and never runs or interprets it. The list that skills read
  (`preview.mjs comments`) puts a comment's words and selector behind a bar and says in its header line whether an owner,
  a reviewer or the agent wrote it. `comments --json` marks nothing that way, so no skill reads it. That line comes from
  a file, which a cloned project can bring along, so a skill takes `owner` for the user in changes to the design only.
- What lies in `.plumb/` may have come with the project too: a link there is never taken for a release, and no release
  is written or cleared through one. The owner's link kept in `link.json` counts only in the folder it was written in.
- Logic lives in exported functions with the entry point at the bottom, behind `isMain` (`scripts/is-main.mjs`), so tests
  import the functions and also run the file as a process. Every hook and script has tests in `tests/`, run with
  `node --test "tests/*.test.mjs"`.
- The hooks run in Claude Code only. Their configuration is `hooks/claude-code.json`, which the Claude manifest
  points to and which refers to files through `${CLAUDE_PLUGIN_ROOT}`, never a relative or absolute path. No file
  is named `hooks/hooks.json` or `hooks.json`: Codex and Antigravity read those names as their own.
- In the agents without the hooks, `rules/design-memory.md` stands in for the session start note. A hook is wired
  to another agent only after it has been run there.
- Comments say why, in at most two lines.
