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

Owner decisions (2026-12-08): the design is built as a Claude Design artifact the user gives input on; and when the
user is unhappy with something Plumb guided them to, Plumb recommends opening an issue on this repository (the
guidance form in `.github/ISSUE_TEMPLATE/`) and may post it for them, only after they have approved the exact text.
Implementing an approved design is the user's choice; it goes through Superpowers when installed, else a similar
workflow. The design file is `DESIGN.md` at the user's project root.

Owner decisions (2026-12-08, later): once the design is built Plumb looks at it rendered and fixes what it sees,
then keeps asking the user what to change and does what they say; the process is done when the user is happy with
the design. Dependencies are installed together with the user, never left to them unguided.

Status: early. Two skills exist: `skills/design` (`/plumb:design`), designed in `docs/2026-12-08-design-skill.md`,
and `skills/setup`, with a reviewer agent, two hooks and three scripts around them. What has and has not been tried is at that page's
end.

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
skills/design/*.md                its reference files (rework, seeing, unchosen parts, techniques, stack, design file,
                                  implementing, reporting a fault)
skills/<name>/SKILL.md            one folder per further skill, with its reference files beside it
claude-code/agents/design-critic.md  the reviewer: an agent in Claude Code, and the brief a read-only subagent gets elsewhere
hooks/claude-code.json            the hooks (Claude Code only): design memory at session start, colour drift after an edit
hooks/*.mjs                       their code (Node, built-in modules only)
skills/setup/SKILL.md             checks what Plumb uses and installs what is missing with the user
scripts/contrast.mjs              a contrast ratio tool the skill runs
scripts/screenshot.mjs            screenshots of a design, so the skill can look at what it built
scripts/doctor.mjs                reports which programs Plumb uses are present
scripts/tokens.mjs                prints a stylesheet's custom properties, to build a design from real values
tests/                            tests for the hooks and scripts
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
node --test "tests/*.test.mjs"      the hook and script tests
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
