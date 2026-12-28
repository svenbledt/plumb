# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project

Plumb is a plugin for interface and web design, for Claude Code, Codex and Antigravity. Before any UI is written it runs a design conversation
with the user, the way a brainstorming skill does for features: what the screen is for, who uses it, one chosen
direction, a real reference. The conversation is interactive: each design decision is put to the user as a short
set of concrete choices with a recommendation and its reason, one at a time. It keeps the decisions in a design file in the user's project so later sessions follow
them, and it checks the built result by looking at it.

The problem it solves: with the look left open, a coding agent returns the average of what it has seen. Three causes,
each of which the plugin answers:

| Cause | Answer |
| --- | --- |
| The agent cannot see what it renders | a screenshot, compare and fix step |
| No design memory between sessions | a design file in the user's project |
| An open brief falls back to the average | one named direction, grounded in a reference the user supplies or approves |

Owner decisions (2026-12-08): the design is built as a Claude Design artifact the user gives input on (reversed on
2026-12-24, below); and when the user is unhappy with something Plumb guided them to, Plumb recommends opening an issue
on this repository (the guidance form in `.github/ISSUE_TEMPLATE/`) and may post it for them, only after they have
approved the exact text.
Implementing an approved design is the user's choice; it goes through Superpowers when installed, else a similar
workflow. The design file is `DESIGN.md` at the user's project root.

Owner decisions (2026-12-08, later): once the design is built Plumb looks at it rendered and fixes what it sees,
then keeps asking the user what to change and does what they say; the process is done when the user is happy with
the design. Dependencies are installed together with the user, never left to them unguided.

Owner decisions (2026-12-24):

- Plumb's own preview replaces the Claude Design artifact as the way a design is shown, in every agent, Claude
  included. This reverses the first decision of 2026-12-08 above, which is kept as history.
- A reviewer's comment changes the design only after the user's yes. The user's own comments count as the user
  speaking. (Since the review of 2026-12-24 the skill takes that for changes to the design only: comments are files, and a
  cloned project can bring some along that are marked as the user's. This narrowing awaits the owner's
  confirmation.)
- People a design is shared with see released versions only; the user sees it live.
- The preview's own frame is always dark. The design inside it is shown as designed.
- Sharing goes through a tunnel from the user's machine (`cloudflared`, which the user installs). Hosting a design on
  the user's own server is a later release and is not built; a service hosted by Plumb is not planned.

Owner decisions (2026-12-26):

- A preview that has ended says on its page that it is completed. The owner's page shows the next preview at the same
  link; a reviewer's page says that a new link will come (`docs/2026-12-26-preview-ending.md`).
- A preview has two links: the host's and the reviewers'. Only the host's can reply to, resolve or delete a comment;
  through the reviewers' one can write comments and nothing else.
- The preview's scrollbars follow its own dark design. That includes the scrollbar of the design's window, unless the
  design styles it; everything else in the design is still shown as designed.
- A lasting public link is to come from the user's own Cloudflare account, so that hosting costs Plumb's owner nothing.
  Plumb first asks whether the user needs to show the preview to customers publicly, and only then recommends it and
  guides them through the setup. When the user is done, what was hosted is removed again. Built in 0.7.0
  (`docs/2026-12-26-hosted-preview.md`).

Owner decisions (2026-12-28):

- Every comment keeps the view its writer had (scroll position, window, animations, a design's own state), so that the
  exact frame can be opened again. It opens in the version the writer saw, with a switch to the current one. Built in
  0.9.0 (`docs/2026-12-28-comment-moment.md`).

Status: early. Three skills exist: `skills/design` (`/plumb:design`), designed in `docs/2026-12-08-design-skill.md`;
`skills/remote-share` (`/plumb:remote-share`), designed with the preview in `docs/2026-12-24-preview-server.md`; and
`skills/setup` (`/plumb:setup`). Around them are a reviewer agent, two hooks, the preview server and four smaller tools.
Codex and a real share through the tunnel are untried; hosting has had real runs on one account. What else has and has not been tried is at the end of those two
pages.

## Layout

The repository root is both the plugin and its marketplace.

```
.claude-plugin/plugin.json        the Claude Code manifest (name, version, description, agent and hooks files)
.claude-plugin/marketplace.json   the marketplace manifest; lists this plugin with source "./"
.codex-plugin/plugin.json         the Codex manifest
.agents/plugins/marketplace.json  the Codex marketplace file
.antigravity-plugin/plugin.json   the Antigravity manifest
rules/design-memory.md            the design memory note for agents without the hooks (Antigravity)
skills/design/SKILL.md            the design skill: the conversation, the design, the design file
skills/design/*.md                its reference files (the preview and its comments, rework, seeing, unchosen parts,
                                  techniques, depth and scroll, 2.5D/POM parallax, 3D scrolling worlds, stack, design
                                  file, implementing, reporting a fault)
skills/remote-share/SKILL.md      shares a design by link with people elsewhere, and stops sharing it
skills/remote-share/hosting.md    the hosted way: on the user's own Cloudflare account, from setup to removal
skills/<name>/SKILL.md            one folder per further skill, with its reference files beside it
claude-code/agents/design-critic.md  the reviewer: an agent in Claude Code, and the brief a read-only subagent gets elsewhere
hooks/claude-code.json            the hooks (Claude Code only): design memory at session start, colour drift after an edit
hooks/*.mjs                       their code (Node, built-in modules only)
skills/setup/SKILL.md             checks what Plumb uses and installs what is missing with the user
scripts/contrast.mjs              a contrast ratio tool the skill runs
scripts/screenshot.mjs            screenshots of a design, so the skill can look at what it built
scripts/doctor.mjs                reports which programs Plumb uses are present
scripts/tokens.mjs                prints a stylesheet's custom properties, to build a design from real values
scripts/scroll-media.mjs          probes clips, extracts seam frames, checks SSIM seams and encodes scroll-world media
scripts/scroll-world-engine.js    portable scroll-as-playhead runtime (storyboard and blob-preloaded video modes)
scripts/preview.mjs               the preview's command line: serve, release, share, comments, look, reply, resolve,
                                  remove, stop
scripts/preview-server.mjs        its web server: the owner's live link and the reviewers' released one
scripts/preview-page.mjs          the page around the design, with the comment panel
scripts/preview-pointer.mjs       the script put into a shown design: points at a place in it, saves and restores its view
scripts/preview-store.mjs         the comment files in the user's project
scripts/preview-tunnel.mjs        finds and runs the tunnel program, and ends a share on time
scripts/preview-serving.mjs       limits, headers and file types the local server and the hosted page share
scripts/comment-rules.mjs         what a comment may be, and how hosted and local ones are merged
scripts/hosted-worker.mjs         the hosted preview itself; it runs at Cloudflare and imports only the shared modules
scripts/preview-hosting.mjs       the record of a hosted preview, and what goes up and comes back
scripts/preview-cloud.mjs         finds and runs Cloudflare's program cf
scripts/preview-host.mjs          host and unhost: sets a hosted preview up and removes it
scripts/on-path.mjs               finds a program through PATH alone, never in the working folder
scripts/is-main.mjs               tells a started script or hook from an imported one, also through a linked folder
tests/*.test.mjs                  tests for the hooks, scripts and manifests
tests/browser.mjs                 a headless browser the page tests drive
tests/fixtures/                   helpers for the tests (a stand-in tunnel program that uses no network, and a preload
                                  that notes every preview server a test starts)
commands/                         slash commands, when a skill needs an explicit entry point
docs/                             designs and decisions, as dated pages (docs/YYYY-MM-DD-<topic>.md)
.github/                          issue forms (guidance, bug, idea) and the pull request template
.coderabbit.yaml, .coderabbit/    the review bot's settings and its guidance per area
examples/                         pages built with and without the plugin, for the README
.claude/rules/                    the rules for working on this repository; they load automatically
```

`commands/` is created when its first file is.

## Rules

- `.claude/rules/skills.md`: how a skill file is written
- `.claude/rules/design-guidance.md`: what the design advice in a skill must hold to
- `.claude/rules/releases.md`: manifests, versions and what counts as breaking
- `.claude/rules/hooks.md`: what a hook or script may do, and how it is tested
- `.claude/rules/commits.md`: commit messages, branches, and that every change goes through a pull request
- `.claude/rules/pull-requests.md`: pull requests and the required AI use disclosure

## Commands

```
claude plugin validate .            check the Claude manifests and the plugin's files
agy plugin validate .               check the Antigravity manifest, agent and rule
node --test "tests/*.test.mjs"      the hook and script tests (Node 21 or newer reads the pattern; on Node 20 leave the
                                    quotes out, in a shell that expands it)
claude --plugin-dir .               start a session with the working copy loaded, no install
/reload-plugins                     in that session, pick up edits
```

To test it the way a user gets it, in a session started outside this folder:

```
/plugin marketplace add <path to this folder>
/plugin install plumb@plumb
```

Once the repository is public, a user adds it with `/plugin marketplace add <owner>/plumb`.

## Done means

- `claude plugin validate .` passes, and `node --test "tests/*.test.mjs"` when a hook or script changed.
- A changed skill has been tried, in Claude Code and in at least one other agent it ships to: load the working copy, give it a real design request in a scratch project, and read
  what it does. A skill is prose that runs; reading it is not testing it.
- A skill that produces UI has had its output opened in a browser and looked at. Say what was looked at.
- `README.md` matches what the plugin does now.
