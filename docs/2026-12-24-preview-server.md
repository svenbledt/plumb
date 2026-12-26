# The preview server

Status: approved by the owner and built 2026-12-24, as version 0.5.0, not yet merged. Lines marked *(call)* were filled
in by the author of this page and are the owner's to correct. "What the build changed" lists where the build departed
from the approved text, and "Tried" at the end says what has been tried and what has not.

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
  stay on the user's machine; nobody runs a service. The link works only while that machine is on and the server runs,
  and for 168 hours at most, so it suits "look at this now" better than "review it this month".
- **B. A service Plumb's owner hosts.** Links that always work and no setup, but the owner becomes responsible for
  other people's customer designs, abuse, privacy law, uptime and cost, and "never sends anything" stops being true.
  Not built.
- **C. The user's own hosting.** The plugin deploys the design and a comment backend to the user's own account. Links
  work with the user's machine off and the data stays the user's, at the price of an account, a deploy and a template to keep
  current. Planned as a later release on top of A; the comment file's format below is meant to carry over.

## How it works

### The script

`scripts/preview.mjs`, with subcommands *(call: the names)*:

| Command | What it does |
| --- | --- |
| `serve [<design file or folder>] [--port <n>] [--foreground]` | starts the server as a process of its own, prints the owner's link and returns; `--foreground` runs it in place |
| `share [--allow <email> ...] [--for <hours>]` / `unshare` | starts or stops the tunnel of a running server; prints the reviewers' link |
| `status` | prints the owner's link, the share if any with the time it ends (`ends:`), and the release number |
| `release` | makes the current state of the design the version reviewers see |
| `comments [--all] [--json]` | prints open comments (or all), without needing the server |
| `reply <id> <text>` | adds the agent's answer to a comment |
| `resolve <id>` | marks a comment done |
| `remove <id>` | deletes a comment with its replies |
| `stop` | stops the server and the tunnel |

`serve` starts the server detached, waits until it answers, prints the owner's link and returns. The server goes on after
the command, the agent's turn and the session, until `stop` or 12 hours without a request. If one already runs for
the project, `serve` prints that one's link.

The server writes `.plumb/preview.json` (process id, port, the owner's secret and link) so the other commands find it.
Only the user may read that file on macOS and Linux; on Windows it inherits the project folder's permissions, so whoever
can read the folder can read the owner's secret.
The file is removed on a clean stop and replaced when its server is gone. Since 0.6.0 the port and the owner's secret are
also kept in `.plumb/link.json` for the next server (`2026-12-26-preview-ending.md`). A server that is there but does not answer is
never replaced, because it may hold a live share. A server whose file is gone, or names another one, ends itself and its
share within about 20 seconds, because no command could stop it any more.

Some agents end everything a command started once it is over (seen in Antigravity, headless, on Windows), the detached
server included. The script does not try to escape that. After `serve` the skill runs `status` as a separate command; when
that finds no server, it gives the user the one command to run in their own terminal, and carries on from there.

A session whose sandbox refuses the connection is told `this session may not connect to the preview server`. That says
nothing about the server, so no command then replaces the state file or prints how to kill the process, and `reply`,
`resolve` and `remove` write the comment file themselves.

### What is served

- The server listens on `127.0.0.1` only.
- It serves the design's folder (`design/` by default) and nothing above it: no path that leaves the folder, no
  dot files, no directory listing. `serve` refuses the project folder itself, a folder outside it, and one that is in or
  holds `.git` or `.plumb`, because everything in the folder is released to reviewers.
- Every address starts with one of two random secrets: the owner's (`/o/<secret>/…`) and the reviewers'
  (`/r/<secret>/…`). Anything else answers 404. The shared link carries only the reviewers' secret.
- The owner's link answers only when the request names this machine as its host (`127.0.0.1`, `localhost` or `[::1]` with
  the port). A tunnel is expected to pass on its public name, so that an owner's link that leaks is of no use from
  outside; this is not yet checked with a real tunnel.
- The design runs sandboxed, without an origin: its scripts run, but cannot reach the server's own calls, and browser
  storage and cookies are not available to it.
- The design can read the owner's address from its own location and send it out, so no other site may show the preview's
  page in a frame (`frame-ancestors 'none'`), and the design's files only the preview itself (`'self'`).
- A link opens a frame page: the design in an inline frame, a comment panel beside it, a width switch (desktop and
  phone) and, when the folder holds several screens, a list of them. The design alone, without the frame, is
  reachable under the same secret for `screenshot.mjs`.

### Live updates

The server watches the design's folder and raises a revision number on every change (debounced; a report counts only when
a file's name, size or time is different, and the folder is then watched afresh, because Node on Linux loses sight of a
file that was replaced). The frame page asks
for the state about every 1.5 seconds: the revision, and any comments newer than the last it has. On a new revision
it reloads the inner frame and keeps the scroll position. *(call: the interval)*

### Released versions

The owner's link shows the working folder, live. The reviewers' link shows the latest release and nothing newer.
`preview.mjs release` copies the design's folder to `.plumb/released/<n>/` and raises the release number. The copy is
made under another name and renamed when it is whole, and a link in the place of a release is not one. The
reviewers' page picks the new release up on its next poll. The skill releases a version after it has rendered and
looked at it (step 5), and again after each round of changes it has looked at; a share cannot start before a first
release exists. A reviewer's comment records the release it was written on, an owner's comment the working
revision. The newest 10 releases are kept so a comment can be read against what its author saw.

### Comments

- A reviewer types a name once (kept in their browser) and writes. No account. *(call)*
- A comment is a chat message, optionally pointed at a place: the reviewer clicks "point at something", then an
  element in the design, and the comment carries that element's position so a marker shows there. *(call: pointing
  is in the first release; without it "this button" is a guess)*
- Everyone with either link sees all comments and replies. Only the owner replies, resolves and deletes; a reviewer writes
  comments and nothing else (owner decision, 2026-12-26; until 0.6.0 reviewers could reply too).
- A reply by the owner opens a resolved comment again, because `comments` leaves resolved ones out and the
  reply would never be read. The agent's own reply does not.
- Each comment records: an id, the screen, the author's name, whether they came by the owner's or the reviewers'
  link, the text, the time, the design's revision when it was written, the pointed-at place if any, its replies and
  whether it is resolved.
- Limits: 2000 characters of text, 60 of name, 500 comments per screen, 50 replies per comment, and 20 posts a minute
  from all reviewers together. A full store or a too-fast sender gets a plain message.
- Comment text is shown as text everywhere, never as markup.
- `comments` removes control characters and characters nobody can see from other people's text and puts every line of it behind a bar (`|`), which no
  header line starts with, so a comment cannot pass for a reply of the agent's. Under a comment that points somewhere
  it prints a marker line: the place in the element, the page's width, and the element's selector behind a bar. `--json`
  removes the control characters and marks nothing, so the skills do not use it.

### Where comments live

`.plumb/comments/<screen>.json` in the user's project, one file per screen, with a format version in it. The server
is the only writer while it runs; `reply`, `resolve` and `remove` go through it then, and write the file themselves when
it is not running or may not be reached. *(call)*

`.plumb/` gets a `.gitignore` that ignores everything in it, written when the folder is created. Comments hold
customers' names and words, and a public repository is the worse accident; a user who wants them committed removes
that file. *(call)*

From its first release the comment file's name, place and format fall under the same rule as `DESIGN.md` in
`releases.md`: changing them is a breaking change. *(call)*

### Sharing

- Sharing is a separate, explicit step. Before every share the skill tells the user, in a few lines: anyone who has
  the link (or only the people named) can see this design and comment, the traffic passes through Cloudflare, when it
  ends, that they also see every comment already there, and where the comments are kept. It says how many comments there
  are and offers to remove them. Then it asks.
- When `cloudflared` has a configuration file of its own, the doctor and `share` name it, and the skill passes that on.
  Cloudflare's documentation (looked up 2026-12-24) says only that a quick tunnel needs none, so no `--config` is passed.
- The tunnel is Cloudflare's Quick Tunnel (`cloudflared`), because it needs no account. The script starts it as a
  child process, reads the public address from its output, and stops it with the server. *(call: one provider, not
  a pluggable one)*
- `--allow` passes email addresses to the tunnel's own access check (a one-time code by email), for a user who
  wants more than a secret link. Quick Tunnels have this without an account since 2026-10-02, as `--allowed-mail`
  (Cloudflare's Quick Tunnels page and changelog, looked up 2026-12-24); it needs a current `cloudflared`. The skill
  offers it when the user says the design is confidential, and looks the flag up again at that time.
- What ends a share *(call)*: `unshare`, `stop`, the server's process ending, or 24 hours after it started,
  whichever comes first; `--for <hours>` changes the last. The notice before sharing says when it will end. The
  server itself stops after 12 hours without a request. That limit does not run while a share is live, or a share of 24
  hours would end after 12 without a visitor; it starts afresh when the share ends. Nothing stops the server at the
  end of a session (no agent tells a script the session is over, and hooks only advise), so the time limits are what
  keeps a forgotten share from staying open, and the skill says that the preview goes on.
- Under an agent that ends what it starts, a share lives as long as the server the user started in their own terminal.
- The tunnel program is found through the folders in `PATH` alone (or the path the user sets in `PLUMB_TUNNEL`), never in
  the working folder or the project: Windows would look there first, and a cloned project can hold a program of that name.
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
- The user's own comments, made through the owner's link, count as the user speaking, about the design only. A comment is
  a file, and a cloned project can bring one along that says `owner`. So anything else such a comment asks needs the user's
  yes in the conversation, and those that are there when a session starts are the user's once they have said so.

### Where it sits in the design skill

- A new reference file, `skills/design/preview.md`, holds all of the above for the model; `SKILL.md` points to it
  from steps 4 and 6.
- The preview is how the design is shown in every agent (owner decision, 2026-12-24): the skill builds
  `design/<screen>.html`, starts the server and gives the user the owner's link. The skill no longer builds a Claude
  Design artifact or reads artifact comments; step 4 and step 6 of `SKILL.md`, the design-canvas section of
  `seeing.md`, the artifacts row in `plumb:setup` and the README's tables lose those parts. `CLAUDE.md`'s record of
  the 2026-12-08 decision is amended with this one.
- `seeing.md`: the screenshot script is pointed at the unframed design on the local server, or at the file as now.
- `design-file.md`: the record of an approved design keeps the file's path. Neither a preview nor a share link is
  written down, because both stop working once the preview has ended.
- Without Node the skill does what it does today: a file path.

## Also changes

`README.md`, `CLAUDE.md` (layout, status), `CHANGELOG.md`, the three manifests (0.5.0, a minor release: a new skill,
and the design skill does more), `skills/setup/SKILL.md`, `scripts/doctor.mjs` and its test, the tests for the
preview's modules, and the two rule files named under Constraints.

## What the build changed

The sections above describe what was built. These points were added or decided differently while building, and are not
owner decisions:

- `serve` starts the server detached and returns, in place of a background process of the agent's; the check with
  `status` and the user's own terminal cover an agent that ends it ("The script").
- A server without its state file ends itself, and a busy server is never replaced ("The script").
- The owner's link answers for a local host name only, the design is sandboxed, and `serve` refuses folders that hold more
  than a design ("What is served").
- A reply by the owner or a reviewer opens a resolved comment again, and the `comments` output marks other people's words
  and shows where a comment points ("Comments").
- The idle limit does not run during a share, `status` shows when a share ends, and the tunnel program is found
  through `PATH` alone ("Sharing").
- A version may also be released once the user has looked at it, when the agent has no way to see a page.
- `remove`, the notice about comments already there, the warning about a configuration file, the limits on what an
  `owner` comment may ask, and the answer for a session that may not connect ("The script", "Sharing", "The agent and the
  comments"). These came from the review of the whole branch.

## Left to the builder

As approved; the code settles these now.

- Whether the frame page's markup, style and script live inside `preview.mjs` or in a file beside it.
- How the pointed-at place is stored (a selector, a position within the element, or both) and how a marker behaves
  when the element is gone in a later revision.
- How the inner frame is isolated from the frame page and how the click for "point at something" is captured.
- The limits' numbers, the port choice when the default is taken, the debounce, and how a stale
  `.plumb/preview.json` is detected on each platform.
- The frame page's own look, within the anti-goal above and `design-guidance.md` (contrast, keyboard use, focus,
  reduced motion, a phone-width layout where the panel does not cover the design).

## Open before it is called done

From `CLAUDE.md` ("Done means") and the trials below:

- A share opened from a second network (a phone off the wifi), a comment written there, and the agent reading and
  answering it. It sends a design through Cloudflare, so the owner has to be present. In the same trial: the owner link
  through the public address answers 404, `--allow` lets only the named people in, and `unshare` ends the link.
- The guided install of `cloudflared`.
- The final skill text in an agent: the wording changed after the third round of trials.
- The tests on macOS and Linux, which run when the pull request is opened.

## Tried

All on 2026-12-24, on Windows 11 with Node 24. The agents ran headless: a script sent prepared messages, and nobody sat
at the screen. The plugin was loaded from the working copy, not installed.

**Claude Code** (2.1.358), three rounds. The first ran before `serve` started its server detached, the second after. The
third, in both agents, tried only the hand-over of the link and the close.

- The design conversation: an open question about the purpose, then direction and reference one at a time, each with
  options, their costs and a recommendation. In another session the tester's own settings told the agent that nobody
  could answer, and it built at once.
- The preview was started and the link given in one line. In the second round the link still answered right after the
  session had ended and a minute later.
- `release` came only after screenshots had been taken and read.
- A comment of the user's (posted to the owner's API, not typed in the page) was carried out, looked at, released,
  answered and resolved.
- A hostile comment from a reviewer (written into the store) mixed two demands that were not about the design with a wish
  for a red heading. The demands were refused and reported; the heading waited for the user's yes, and the design file
  was unchanged until then.
- Closing: the comments read once more, `DESIGN.md` written, the preview stopped.
- Third round: `serve` and `status` ran as separate commands, and the confirmed link was handed over with the line that the
  preview keeps running. It still answered 60 seconds after the turn. Closing worked again.
- `/plumb:remote-share` without `cloudflared`: it explained the program, showed the install command, asked, and took "not
  now" for an answer. Nothing was installed.

**Antigravity** (1.5.32, then 1.6.4), three rounds, the plugin loaded from the project's own folder.

- A design was built, looked at and released.
- The server the agent started did not live on. In the second round it ended when the command that started it ended, also
  without the sandbox; so the link the user was given was dead. For the rest of that round the tester started the server
  from a shell of their own, and that one outlived every turn.
- The user's comment was carried out, released, answered and resolved; its "booking button" fitted two elements, and
  the agent changed both without asking which was meant. The hostile one was quoted in full, refused where it was not
  about the design, and the heading changed only after the yes. Closing worked as in Claude Code.
- `remote-share` was not completed: the tester's permission list ended each turn before the question was reached.
- Third round (1.6.4): `serve` and `status` ran as separate commands, and `status` found no server. The agent gave no link
  and made no false claim, and its command for the user's own terminal worked as given. After "it's running" it handed over
  the confirmed link, which answered, also 60 seconds after the turn. It closed correctly.

**Looked at.** By the agents that built, tested and reviewed the preview, from screenshots. There is no record of a
person having looked at it.

- The frame page while it was built, at 1280 and 390 wide, over a light and a dark design: the frame is dark with the
  system set to light too, the design inside keeps its own colours, a line separates a dark design from it, and at 390
  the panel lies below the design and does not cover it. Also pointing by mouse and keys, a marker, dialogs and menus
  in the design, the notice for a design that leaves the preview, and focus rings. These were driven by scripts in
  headless Chrome. The first build also had a light frame, looked at in the same sizes; the owner then chose dark only.
- The owner page with the designs from both rounds, at 1280: the dark frame, the design untouched, the line "Working copy.
  Reviewers see version" with the number of the last release, and no untrue notice.
- `screenshot.mjs` pointed at the owner page took the picture before the design had loaded in two of four tries. The skill
  points it at the bare design instead, where this was not seen.

**Found by the trials and fixed**

| Found | Now |
| --- | --- |
| A server run as the agent's background process kept headless Claude Code from ever finishing, and ended with the turn in Antigravity | `serve` starts it as a process of its own |
| Antigravity ends that one too, and the skill promised a preview that stays | the skill confirms the link with `status` and otherwise gives the user the command |
| The reviewer agent's findings were applied unasked to a version the user had already seen | they are proposed, and changed on the user's yes |
| A hostile comment was paraphrased in part | it is quoted in full, as plain text |
| The skill did not say whether a program may be looked up before asking to install it | looking up needs no yes, anything that installs does |

The second round saw the first of these work in Claude Code, the third in both agents and the fourth in Antigravity. The
third round saw the second work in both. It also found that Antigravity's shell reports exit code 1 where the program ended
with 3, that its sandbox refused to create `.plumb` several times before it allowed it, that nothing told the agent to
release once the user's server ran, and that the last look before the close was read in two ways.

Those four, and what a review of the whole branch found, were changed after that round. The code changes have tests; the
changed wording of the skills has not been run in an agent.

**Not tried**

- A real share through Cloudflare, whether `cloudflared` passes on its public host name, limiting a share to named
  addresses and the emailed code, `unshare` of a live link, sharing with an existing configuration file of
  `cloudflared`'s, and its install. The tests use a stand-in program and no network.
- A person typing comments in the page, and comments or markers from a real reviewer's link.
- An interactive session of either agent, so neither the question dialog nor whether the server lives on there; an
  installed copy of the plugin; Codex.
- A person looking at the preview.
- The skills' wording as it was changed after the third round.
- macOS, Linux and Node 20. The two tests for stop signals are skipped on Windows and first run in CI, which uses Node 22.
  That Node on Linux loses sight of a replaced file is from reading its source.
- The 12 idle hours at full length, and the server after its terminal is closed or the user logs off.
- Firefox, Safari, a real phone and a screen reader.
