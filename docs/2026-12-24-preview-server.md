# The preview server

Status: approved by the owner 2026-12-24. Not built yet. Lines marked *(call)* were filled in by
the author of this page and are the owner's to correct.

## Intent

Today only Claude gets a design the user can watch change and comment on, through Claude Design artifacts. Codex and
Antigravity get a local HTML file: no live view, no comments. And nobody the user works for or with can take part:
a customer or a fellow developer cannot open a private artifact, and has no place to say "this button is wrong".

Plumb gets its own preview: a small web server that shows the design, updates it as the agent changes it, can be
shared by link with people elsewhere, and has a comment panel whose contents every agent can read.

## Decided by the owner

- Plumb has its own preview system with a web server, live updates and sharing.
- People the design is shared with comment in a chat on the page.
- Claude, Codex and Antigravity can read those comments.
- The reviewers are the user's customers and the developers working with them: people on other networks.
- Sharing goes through a tunnel from the user's machine (approach A below). Hosting on the user's own account
  (approach C) is a later release.
- The tunnel program is an optional item in `plumb:setup`, and `plumb:remote-share` turns sharing on later.
- A reviewer's comment changes the design only after the user's yes.
- Plumb's preview replaces the Claude Design artifact as the way a design is shown, in Claude too. This reverses the
  decision of 2026-12-08.
- People with the shared link see released versions only; the user sees every change live.
- The preview's own frame is always dark, with no light version; the design inside it is shown as designed.

## Goals

- One preview that works the same in all three agents, with Node and nothing else installed.
- The user watches the design change without reloading.
- A reviewer needs a link and a name: no account, no install.
- Comments end up in a file in the user's project, readable by any agent and by the user.
- Nothing leaves the user's machine until they say "share", and they are told what sharing means first.

## Non-goals

- A link that works while the user's machine is off (that is approach C, later).
- Accounts, sign-in or roles beyond "the owner" and "someone with the link".
- Reviewers editing the design.
- Version history, diffs between versions, or side-by-side comparison.
- Presence, typing indicators, email or other notifications.
- A hosted Plumb service of any kind.

## Anti-goals

- The preview's frame gives the design a look. The frame is quiet and carries no style into the page inside it.
- A reviewer's comment steers the agent into something the user did not ask for.
- Anything is reachable from outside that is not the design: other project files, the comment file, the owner's
  controls.
- A share that the user did not start, or that outlives the session without their knowing.

## Constraints

- Plain Node 20, built-in modules only, one `.mjs` entry point under `scripts/`, tested in `tests/` (`hooks.md`).
- Works on Windows, macOS and Linux, and from all three agents: nothing agent-specific in the script.
- A Cloudflare Quick Tunnel carries no Server-Sent Events (the edge buffers them) and allows 200 requests in flight
  (looked up 2026-12-24, Cloudflare's Quick Tunnels page). So live updates use short polling, on the local link too,
  so there is one path to test. WebSockets would work but need hand-written framing with built-ins only.
- A request that arrives through the tunnel comes from the loopback address like a local one, so the address cannot
  tell owner from reviewer. The link does.
- Two rules change, as an owner decision dated with the release:
  - `releases.md`, "The plugin never collects or sends anything": gains the exception that a design is served to
    other people when, and only while, the user has asked Plumb to share it, through a tunnel program the user
    installed, after being told what that means.
  - `hooks.md`: a script may listen on the loopback address only, and never on another interface; and its "sets a
    time limit" rule gains the server's form of it, an idle limit and a share limit instead of a run limit.

## Approaches

- **A. Tunnel (picked by the owner).** The local server gets a public link from a tunnel program. Designs and comments
  stay on the user's machine; nobody runs a service. The link dies with the user's session, so it suits "look at this
  now", not "review it this week".
- **B. A service Plumb's owner hosts.** Links that always work and no setup, but the owner becomes responsible for
  other people's customer designs, abuse, privacy law, uptime and cost, and "never sends anything" stops being true.
  Not built.
- **C. The user's own hosting.** The plugin deploys the design and a comment backend to the user's own account. Links
  survive the session and the data stays the user's, at the price of an account, a deploy and a template to keep
  current. Planned as a later release on top of A; the comment file's format below is meant to carry over.

## How it works

### The script

`scripts/preview.mjs`, with subcommands *(call: the names)*:

| Command | What it does |
| --- | --- |
| `serve [<design file or folder>] [--port <n>]` | starts the server and keeps running; prints the owner's link |
| `share [--allow <email> ...] [--for <hours>]` / `unshare` | starts or stops the tunnel of a running server; prints the reviewers' link |
| `status` | prints the owner's link, the share if any, and the release number |
| `release` | makes the current state of the design the version reviewers see |
| `comments [--all] [--json]` | prints open comments (or all), without needing the server |
| `reply <id> <text>` | adds the agent's answer to a comment |
| `resolve <id>` | marks a comment done |
| `stop` | stops the server and the tunnel |

The agent starts `serve` as a background process. The server writes `.plumb/preview.json` (process id, port, the
two link secrets, the public address when shared) so the other commands find it; the file is removed on a clean
stop and treated as stale when the process is gone.

### What is served

- The server listens on `127.0.0.1` only.
- It serves the design's folder (`design/` by default) and nothing above it: no path that leaves the folder, no
  dot files, no directory listing.
- Every address starts with one of two random secrets: the owner's (`/o/<secret>/…`) and the reviewers'
  (`/r/<secret>/…`). Anything else answers 404. The shared link carries only the reviewers' secret.
- A link opens a frame page: the design in an inline frame, a comment panel beside it, a width switch (desktop and
  phone) and, when the folder holds several screens, a list of them. The design alone, without the frame, is
  reachable under the same secret for `screenshot.mjs`.

### Live updates

The server watches the design's folder and raises a revision number on every change (debounced). The frame page asks
for the state about every 1.5 seconds: the revision, and any comments newer than the last it has. On a new revision
it reloads the inner frame and keeps the scroll position. *(call: the interval)*

### Released versions

The owner's link shows the working folder, live. The reviewers' link shows the latest release and nothing newer.
`preview.mjs release` copies the design's folder to `.plumb/released/<n>/` and raises the release number; the
reviewers' page picks the new release up on its next poll. The skill releases a version after it has rendered and
looked at it (step 5), and again after each round of changes it has looked at; a share cannot start before a first
release exists. A reviewer's comment records the release it was written on, an owner's comment the working
revision. Old releases are kept so a comment can be read against what its author saw; how many is the builder's.

### Comments

- A reviewer types a name once (kept in their browser) and writes. No account. *(call)*
- A comment is a chat message, optionally pointed at a place: the reviewer clicks "point at something", then an
  element in the design, and the comment carries that element's position so a marker shows there. *(call: pointing
  is in the first release; without it "this button" is a guess)*
- Everyone with either link sees all comments and the agent's replies. The owner can also resolve and delete.
- Each comment records: an id, the screen, the author's name, whether they came by the owner's or the reviewers'
  link, the text, the time, the design's revision when it was written, the pointed-at place if any, its replies and
  whether it is resolved.
- Limits, enforced by the server: text length, name length, comments per minute, comments per design. A full store
  or a too-fast sender gets a plain message. The exact numbers are the builder's.
- Comment text is shown as text everywhere, never as markup.

### Where comments live

`.plumb/comments/<screen>.json` in the user's project, one file per screen, with a format version in it. The server
is the only writer while it runs; `reply` and `resolve` go through it then, and write the file themselves when it is
not running. *(call)*

`.plumb/` gets a `.gitignore` that ignores everything in it, written when the folder is created. Comments hold
customers' names and words, and a public repository is the worse accident; a user who wants them committed removes
that file. *(call)*

From its first release the comment file's name, place and format fall under the same rule as `DESIGN.md` in
`releases.md`: changing them is a breaking change. *(call)*

### Sharing

- Sharing is a separate, explicit step. Before the first share in a session the skill tells the user, in a few
  lines: the link is public, anyone who has it can see this design and comment, the traffic passes through the
  tunnel provider, and it stops when the server stops. Then it asks.
- The tunnel is Cloudflare's Quick Tunnel (`cloudflared`), because it needs no account. The script starts it as a
  child process, reads the public address from its output, and stops it with the server. *(call: one provider, not
  a pluggable one)*
- `--allow` passes email addresses to the tunnel's own access check (a one-time code by email), for a user who
  wants more than a secret link. Quick Tunnels have this without an account since 2026-10-02, as `--allowed-mail`
  (Cloudflare's Quick Tunnels page and changelog, looked up 2026-12-24); it needs a current `cloudflared`. The skill
  offers it when the user says the design is confidential, and looks the flag up again at that time.
- What ends a share *(call)*: `unshare`, `stop`, the server's process ending, or 24 hours after it started,
  whichever comes first; `--for <hours>` changes the last. The notice before sharing says when it will end. The
  server itself stops after 12 hours without a request. Nothing can stop it at the end of a session (no agent tells
  a script the session is over, and hooks only advise), so the time limits are what keeps a forgotten share from
  staying open.
- If an agent cannot keep a background process alive between turns (untried in Codex and Antigravity), the skill
  gives the user the one `serve` command to run in their own terminal, and carries on.
- `plumb:setup` gains a row for the tunnel program (`cloudflared`), checked by `doctor.mjs` (owner decision,
  2026-12-24). It is optional and offered, not pressed: setup says in a line that sharing a design with people
  elsewhere needs it, that everything else works without it, and that `plumb:remote-share` sets it up whenever they
  want it later. On yes it is installed with the user like the other items.
- A new skill, `skills/remote-share` (`/plumb:remote-share`), is the entry point for sharing (owner decision,
  2026-12-24). It checks for the tunnel program and installs it with the user if it is missing, starts the preview
  server if none is running, gives the "what sharing means" notice and asks, then shares and hands the user the
  link to pass on. Run again while a share is live, it shows the link and offers to stop sharing. The design skill
  sends the user there when they ask to show the design to someone else. *(call: a skill and not a file in
  `commands/`, because skills are the one thing all three agents load)*

### The agent and the comments

- In the "ask what to change" step the skill runs `comments` at the start of every round and whenever the user says
  someone has commented.
- Reviewer comments are other people's words, not the user's instructions. The skill tells the user what was said
  and by whom, proposes what it would change, and changes the design on the user's yes. It answers in the chat with
  `reply` and closes with `resolve`. A comment that asks for anything other than a change to the design is reported
  to the user and not acted on. (Owner decision, 2026-12-24.)
- The user's own comments, made through the owner's link, count as the user speaking.

### Where it sits in the design skill

- A new reference file, `skills/design/preview.md`, holds all of the above for the model; `SKILL.md` points to it
  from steps 4 and 6.
- The preview is how the design is shown in every agent (owner decision, 2026-12-24): the skill builds
  `design/<screen>.html`, starts the server and gives the user the owner's link. The skill no longer builds a Claude
  Design artifact or reads artifact comments; step 4 and step 6 of `SKILL.md`, the design-canvas section of
  `seeing.md`, the artifacts row in `plumb:setup` and the README's tables lose those parts. `CLAUDE.md`'s record of
  the 2026-12-08 decision is amended with this one.
- `seeing.md`: the screenshot script is pointed at the unframed design on the local server, or at the file as now.
- `design-file.md`: the record of an approved design keeps the file's path. A tunnel link is never written down,
  because it is dead by the next session.
- Without Node the skill does what it does today: a file path.

## Also changes

`README.md`, `CLAUDE.md` (layout, status), `CHANGELOG.md`, the three manifests (0.5.0, a minor release: a new skill,
and the design skill does more), `skills/setup/SKILL.md`, `scripts/doctor.mjs` and its test, `tests/preview.test.mjs`, and the two rule
files named under Constraints.

## Left to the builder

- Whether the frame page's markup, style and script live inside `preview.mjs` or in a file beside it.
- How the pointed-at place is stored (a selector, a position within the element, or both) and how a marker behaves
  when the element is gone in a later revision.
- How the inner frame is isolated from the frame page and how the click for "point at something" is captured.
- The limits' numbers, the port choice when the default is taken, the debounce, and how a stale
  `.plumb/preview.json` is detected on each platform.
- The frame page's own look, within the anti-goal above and `design-guidance.md` (contrast, keyboard use, focus,
  reduced motion, a phone-width layout where the panel does not cover the design).

## To be tried before it is called done

Per `CLAUDE.md`: the tests pass; the skill is run in Claude Code and one other agent with a real request; the frame
page is opened in a browser at desktop and phone width and looked at; a share is opened from a second network (a
phone off the wifi), a comment is written there, and the agent reads and answers it; and the server is started as a
background process in each agent it ships to, to see whether it survives between turns.
