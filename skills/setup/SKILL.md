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

Plumb runs in several coding agents (Claude Code, Codex, Antigravity). Work out which one this session
is from your own tools and instructions, leave out rows that do not exist there, and give install steps for that
agent only.

Check quietly, then show the user one short table: what Plumb uses, whether it is present, and what it is for.

| What | How to check | What it is for | Without it |
| --- | --- | --- | --- |
| Node 20 or newer | `node --version` | the preview (watching a design live and commenting on it), the contrast, screenshot and token tools, and in Claude Code the two hooks | contrast and screenshots by other means; in Claude Code, no design reminder at session start and no colour notes |
| Chrome, Edge or Chromium | the doctor script below | Plumb looking at its own designs | Plumb asks the user to be its eyes |
| A browser tool in the session | your tool list (a browser extension or built-in browser, Playwright) | checking hover, focus and other states | still images only |
| A documentation or search tool | your tool list (a documentation lookup such as Context7, web search, a fetch tool) | checking that a recommended library or browser feature is current | suggestions from memory, marked as possibly dated |
| Superpowers | your skill list (a `writing-plans` skill) | implementing an approved design with plans and reviews | Plumb's own shorter plan, build and check steps |
| GitHub CLI, signed in | the doctor script below | posting a feedback issue for the user | Plumb gives a link to open by hand |
| The tunnel program (`cloudflared`) | the doctor script below | sharing a design by link with people elsewhere | no share through this machine |
| Cloudflare's program (`cf`), with a free Cloudflare account | the doctor script below (its `hosting:` line) | hosting a design on the user's own account, so that its link works while their machine is off | sharing works only while the machine is on |
| `ffmpeg` (includes `ffprobe`) | the doctor script below (its `media:` line) | extracting seam frames, checking seam continuity and encoding clips for 3D scrolling worlds | storyboarded preview only; no local clip processing |

With Node present, one command covers the programs:
`node "<scripts>/doctor.mjs"`, where `<scripts>` is the plugin's `scripts` folder, `../../scripts` from the folder this file
is in. Without Node, check the others yourself with the commands the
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
  distribution's own package, or the installer from nodejs.org). A new terminal, and a restart of the agent, may
  be needed before `node` is found; say so.
- **A browser**: almost every machine has one of the three. If the doctor finds none but the user has one in an
  unusual place, set `PLUMB_BROWSER` to its path. Otherwise the package manager installs Chromium or Chrome.
- **A browser tool**: this is an extension or connection the user enables in their agent's own settings. Tell them
  where; you cannot enable it for them.
- **A documentation or search tool**: a connection or plugin the user adds in their agent's own settings (a
  documentation lookup, or web search where their plan has it). Tell them where; you cannot enable it for them.
- **Superpowers**: a plugin with its own install step per agent. In Claude Code the user runs
  `/plugin install superpowers@claude-plugins-official` (adding that marketplace first if it is not listed); in
  Antigravity, `agy plugin install https://github.com/obra/superpowers`; in Codex, they find it under `/plugins`. Then
  they start a new session.
- **GitHub CLI**: the package manager (`winget install GitHub.cli`, `brew install gh`), then `gh auth login`, which
  the user completes in their browser.
- **The tunnel program**: the package manager (`winget install Cloudflare.cloudflared`, `brew install cloudflared`,
  Cloudflare's package repository on Linux; look the current command up when a documentation tool is there), with no
  account and no sign-in. Limiting a share to named people needs version 2026.9.2 or newer. Offer it once and do not
  press: one line on what it is for, that everything else works without it, and that `plumb:remote-share` sets it up
  whenever they want it. It does not count as missing for the task unless the user asked to share.
- **Cloudflare's program**: `npm install --global cf`, with Node 22.19 or newer. Treat it like the tunnel program: it counts
  as missing only when the user wants a design hosted, and `plumb:remote-share` then goes through it with them, the account
  and the sign-in included.
- **`ffmpeg` (includes `ffprobe`)**: the system's package manager (`winget install Gyan.FFmpeg`, `brew install ffmpeg`,
  `sudo apt install ffmpeg`, `sudo dnf install ffmpeg` or `sudo pacman -S ffmpeg`). A new terminal may be needed before
  `ffmpeg` is on `PATH`; say so. Treat it like the tunnel program: it counts as missing only when the user chooses a 3D
  scrolling world and wants to process video clips.

Skipping is always allowed and is never argued with. Say in a line what Plumb will do instead.

## 3. Finish

Show the table once more with the new state, in a few lines, and go back to what the user was doing. If something
was installed that needs a new session to take effect, say which, and that everything else already works.
