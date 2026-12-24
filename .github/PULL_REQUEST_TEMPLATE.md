## What this changes

<!-- One or two sentences, on the change's own terms. Link the issue: "Closes #12". -->

## Why

<!-- The situation that showed the problem. For a change to a skill's advice: what Plumb did before, and why that was wrong. -->

## How it was tried

<!-- A skill is prose that runs; reading it is not testing it. Say what you asked Plumb, what it did, and what you looked at. -->

- Request given:
- What Plumb did:
- Design looked at (in the preview or as a file, and what you saw):

## AI use

<!-- Required; a check fails the pull request without it. Tick exactly one box. Using AI is fine: this is so a
     reviewer knows what they are reading. If AI was used, name every model and the tool it ran in. -->

- [ ] No AI was used for this pull request
- [ ] AI was used for this pull request

Model and tool: <!-- for example: Claude Opus 5.5 in Claude Code; write "none" if no AI was used -->

## Checklist

- [ ] `claude plugin validate .` passes
- [ ] A changed skill was run with the working copy loaded (`claude --plugin-dir .`), not only read
- [ ] The change gives no project a fixed look: no favourite typeface, palette or layout (`.claude/rules/design-guidance.md`)
- [ ] The wording is this project's own, not copied from an article, another plugin or a prompt collection
- [ ] `README.md` still matches what the plugin does
- [ ] Commit messages follow Conventional Commits (`.claude/rules/commits.md`), with no tool or AI attribution
- [ ] Breaking change (a renamed skill or command, or a change to the name, place or format of the design file or the comment files): marked with `!` and noted above, or not applicable
