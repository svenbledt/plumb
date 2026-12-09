---
name: setup
description: Use when Plumb is used for the first time in a project, when a Plumb step failed or was skipped because a program or connection is missing, or when the user asks to set up, check or fix Plumb.
---

# Setting Plumb up

Plumb's skills work with nothing else installed, but several of its steps are better, or only possible, with a few
programs and connections present. This skill finds out what is there and installs what is missing together with the
user. The user is never left with a bare error or a list of things to go and work out alone, and nothing is
installed on their machine without their yes.

## 1. Find out what is there

Check quietly, then show the user one short table: what Plumb uses, whether it is present, and what it is for.

| What | How to check | What it is for | Without it |
| --- | --- | --- | --- |
| Node 20 or newer | `node --version` | the two hooks, the contrast tool, the screenshot tool | no design reminder at session start, no colour notes, contrast and screenshots by other means |
| Chrome, Edge or Chromium | the doctor script below | Plumb looking at its own designs | Plumb asks the user to be its eyes |
| A browser tool in the session | your tool list (Claude in Chrome, a built-in browser, Playwright) | checking hover, focus and other states | still images only |
| The Claude artifacts connection | your tool list (an artifacts `guide` tool) | building the design as a Claude Design artifact | the design is a local HTML file |
| A documentation or search tool | your tool list (a documentation lookup such as Context7, web search, a fetch tool) | checking that a recommended library or browser feature is current | suggestions from memory, marked as possibly dated |
| Superpowers | your skill list (`superpowers:writing-plans`) | implementing an approved design with plans and reviews | Plumb's own shorter plan, build and check steps |
| GitHub CLI, signed in | the doctor script below | posting a feedback issue for the user | Plumb gives a link to open by hand |

With Node present, one command covers the programs:
`node "${CLAUDE_PLUGIN_ROOT}/scripts/doctor.mjs"`. Without Node, check the others yourself with the commands the
platform has.

If everything the user's task needs is present, say so in one line and stop. Do not walk someone through setup they
do not need.

## 2. Install what is missing, together

Take the missing items one at a time, the one that matters most for what the user is about to do first. For each:

1. Say in one or two sentences what it is, what Plumb uses it for, and what they lose without it.
2. Give the exact step for their system, not a general pointer. Work out the system first (Windows, macOS, which
   Linux; which package manager is present: `winget`, `brew`, `apt`, `dnf`, `pacman`) and name the one command or the
   one click that does it there.
3. Ask through the question dialog when it is available: install it now together (recommended when the task
   needs it), skip it for now, or they will do it themselves later.
4. On yes, run the command if it is one you can run. If it needs administrator rights, a password or a browser
   sign-in, do not try to get around that: tell the user exactly what to type or click, and that typing
   `! <command>` at the prompt runs it in this session. Never ask for a password or a token and never type one.
5. Check that it worked by running the check from the table again, and say so. If it did not, read the error with
   them and try the next sensible way once; then offer to skip it and carry on without.

What each one takes:

- **Node**: the system's package manager (`winget install OpenJS.NodeJS.LTS`, `brew install node`, the
  distribution's own package, or the installer from nodejs.org). A new terminal, and a restart of Claude Code, may
  be needed before `node` is found; say so.
- **A browser**: almost every machine has one of the three. If the doctor finds none but the user has one in an
  unusual place, set `PLUMB_BROWSER` to its path. Otherwise the package manager installs Chromium or Chrome.
- **A browser tool**: this is a Claude extension or connection the user enables in their own settings. Tell them
  where; you cannot enable it for them.
- **The artifacts connection**: likewise a connection in the user's Claude settings. Say that the design will be a
  local file until it is there.
- **A documentation or search tool**: a connection or plugin the user adds in their own Claude settings (a
  documentation lookup, or web search where their plan has it). Tell them where; you cannot enable it for them.
- **Superpowers**: a Claude Code plugin. The user installs it with `/plugin install superpowers@claude-plugins-official`
  (adding that marketplace first if it is not listed), then starts a new session.
- **GitHub CLI**: the package manager (`winget install GitHub.cli`, `brew install gh`), then `gh auth login`, which
  the user completes in their browser.

Skipping is always allowed and is never argued with. Say in a line what Plumb will do instead.

## 3. Finish

Show the table once more with the new state, in a few lines, and go back to what the user was doing. If something
was installed that needs a new session to take effect, say which, and that everything else already works.
