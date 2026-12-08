# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project

Plumb is a Claude Code plugin for interface and web design. Before any UI is written it runs a design conversation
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
guidance form in `.github/ISSUE_TEMPLATE/`). It never opens one itself.

Status: scaffold only. The manifests are in place; no skill has been written yet. The skill's design is proposed in
`docs/2026-12-08-design-skill.md`; do not write the skills until the owner has approved it.

## Layout

The repository root is both the plugin and its marketplace.

```
.claude-plugin/plugin.json        the plugin manifest (name, version, description)
.claude-plugin/marketplace.json   the marketplace manifest; lists this plugin with source "./"
skills/<name>/SKILL.md            one folder per skill, with its reference files beside it
commands/                         slash commands, when a skill needs an explicit entry point
hooks/                            hooks, only when a skill cannot do the job
docs/                             designs and decisions, as dated pages (docs/YYYY-MM-DD-<topic>.md)
.github/                          issue forms (guidance, bug, idea) and the pull request template
.claude/rules/                    the rules for working on this repository; they load automatically
```

`skills/`, `commands/`, `hooks/` and `docs/` are created when their first file is.

## Rules

- `.claude/rules/skills.md`: how a skill file is written
- `.claude/rules/design-guidance.md`: what the design advice in a skill must hold to
- `.claude/rules/releases.md`: manifests, versions and what counts as breaking
- `.claude/rules/commits.md`: commit messages
- `.claude/rules/pull-requests.md`: pull requests and the required AI use disclosure

## Commands

```
claude plugin validate .            check both manifests and the plugin's files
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

- `claude plugin validate .` passes.
- A changed skill has been tried: load the working copy, give it a real design request in a scratch project, and read
  what it does. A skill is prose that runs; reading it is not testing it.
- A skill that produces UI has had its output opened in a browser and looked at. Say what was looked at.
- `README.md` matches what the plugin does now.
