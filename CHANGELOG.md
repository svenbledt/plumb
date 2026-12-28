# Changelog

Releases follow semantic versioning; `.claude/rules/releases.md` says what counts as patch, minor and major.

## 0.9.1 - 2026-12-28

A preview tab that was open while Plumb was updated went on with the old page: a comment written in it was saved without
its view, and nobody was told.

- An open page notices that its preview is now a newer one and reloads by itself. While a comment or a reply is being
  written it waits, says so in the bar, and reloads once the text is sent.
- This holds from 0.9.1 on. Reload a tab opened with an earlier version once yourself.
- `preview.mjs look` names such a tab among the reasons when a comment has no view.

## 0.9.0 - 2026-12-28

A comment in the preview keeps the view it was written in, so that you and Plumb can open the exact frame its writer saw.

- Every comment saves how far the page and its scrolled parts were scrolled, the window's size, and where animations and
  videos stood. It is taken when the place is pressed, or when the first letter is typed. A line above the button says so.
- **Show view** under a comment, on the owner's page, puts the design back to that view. A comment on a released version
  opens in that version, with a switch to the design as it is now, while it is one of the last ten. One on the working
  copy opens in the design as it is now, and a hosted page shows every view in its newest version.
- A design that draws its own frames (a canvas, WebGL, smoothed motion) can add its own state through two events,
  `plumb:save` and `plumb:show`, and say when its frame is drawn; `skills/design/preview.md` says how.
- `preview.mjs look <id> <folder>` takes a picture of that view, and with `--now` of the same view in the current design,
  so Plumb looks before it judges a comment and compares after a change. `preview.mjs comments` prints a `moment` line.
- Comments written before this version work as before, without a view. A page hosted before it saves none until `host` has
  been run again.

## 0.8.0 - 2026-12-28

Plumb now supports the full spectrum of depth, parallax, and 3D scrolling worlds natively, plus an interactive showcase deployed to GitHub Pages.

- `skills/design/techniques.md` routes into three focused on-demand guides: `depth-and-scroll.md` (rate-differential
  parallax, sticky scenes, scrollytelling data narratives), `parallax-webgl.md` (layered 2.5D transparent-PNG Three.js
  scenes with `SRGBColorSpace` and WebGPU/TSL parallax occlusion mapping), and `scroll-world.md` (continuous
  scroll-scrubbed 3D worlds with the 3-piece chain, seam rule, backend-agnostic capability checks and live generator
  recommendations, and a two-stage storyboard-first workflow).
- `scripts/scroll-media.mjs` wraps `ffmpeg` and `ffprobe` safely via `PATH` for `probe` (including keyframe interval),
  true-EOF `frame`, SSIM `verify-seam`, scrub-friendly `encode`, and `poster`.
- `scripts/scroll-world-engine.js` ships a zero-dependency, browser-tested scroll-as-playhead runtime supporting
  storyboard mode, blob-preloaded video scrubbing, mobile 9:16 switching, and `prefers-reduced-motion` still chapters.
- `scripts/doctor.mjs` and `plumb:setup` report optional `ffmpeg`/`ffprobe` availability for 3D scrolling worlds.
- Added `examples/plumb-showcase.html`, `docs/images/plumb-showcase.mp4`, and `.github/workflows/pages.yml` to publish
  the interactive showcase via GitHub Pages.

## 0.7.0 - 2026-12-26

A design can be hosted on the user's own Cloudflare account, so that its link works while their machine is off.

- `plumb:remote-share` asks whether customers are to open the design while the user's machine is off. If so, it recommends
  hosting, says what that means and goes through the setup: a free Cloudflare account, Cloudflare's program `cf` and the
  sign-in, which the user does.
- `preview.mjs host` puts the last released version and its comments online and prints two links, the user's and the
  reviewers'. `release` then updates the page at the same address, and comments, replies and deletions are the same there
  and in the local preview.
- `preview.mjs unhost` fetches the comments, deletes everything at Cloudflare and checks that the address is dead. The design
  skill offers it when the work is closed. A page nobody removes deletes the design after 14 days, or the 1 to 60 chosen,
  and the comments 14 days later.
- `plumb:setup` and `scripts/doctor.mjs` list `cf` as optional.

## 0.6.0 - 2026-12-26

A preview that has ended says so, and the next one shows in the same page.

- After 10 seconds without an answer the preview's page says that the preview is completed, in place of a design under
  a line about a fault. Your page shows the next preview by itself, with a half-written comment still there. A reviewer's
  page says that a new preview comes with a new link.
- The next preview of a project has the same private link as the one before, unless another program has taken its port.
  For that the link stays in `.plumb/link.json` when a preview ends. A copied or cloned project gets a link of its own.
- People with the shared link can write comments and nothing else. Replying, like resolving and deleting, now needs the
  user's own link.
- The scrollbars of the preview's page are in its own greys, the one of the design's window included. A design that styles
  its own scrollbar keeps it.

## 0.5.0 - 2026-12-24

Designs are shown in Plumb's own preview instead of a Claude Design artifact, and can be shared by link with people
elsewhere. The preview was tried in Claude Code and Antigravity, on Windows. Codex is still untried, and so is a real
share through Cloudflare.

- The preview (`scripts/preview.mjs`): a small web server on the user's machine that shows the design, follows every
  change without a reload, and takes comments, which can point at a place in the design. Every agent can read them,
  answer them, mark them done and, when the user wants it, remove them. They are kept in `.plumb/comments/` in the
  project, which git ignores. A comment marked as the user's counts for changes to the design only, since a cloned
  project can bring one along.
- The preview is a program of its own and keeps running after the session, until it is stopped or has gone 12 hours
  without use; the hours do not count while a design is shared. `serve --foreground` runs it in the terminal instead. An
  agent that ends what it starts, as Antigravity did when tried, gives the user the command to run in their own
  terminal; that was tried there and worked. An agent whose sandbox may not connect to a running server says so and
  leaves the server alone.
- The design skill also starts when the user says someone commented on a design, and takes up the comments.
- The design skill no longer builds a Claude Design artifact, in Claude either. It writes `design/<screen>.html` and
  shows it in the preview; without Node it gives the file's path. Artifacts from earlier versions stay where they are.
- `plumb:remote-share` skill: shares a design by link through a Cloudflare Quick Tunnel, after telling the user what
  that means. People with the link see released versions only and need a name but no account; what they ask for
  changes the design only after the user's yes. A share ends after 24 hours unless the user picks another limit. It can
  be limited to named email addresses, and those people then also need the code Cloudflare emails them. Before sharing the
  user is told that people with the link also see the comments already there, and can have them removed.
- `plumb:setup` offers the tunnel program (`cloudflared`) as an optional item and no longer lists the artifacts
  connection. `scripts/doctor.mjs` reports whether it is there. The doctor and `share` warn when `cloudflared` has a
  configuration file of its own, which may affect a share.
- The scripts and hooks also run when the plugin's folder is reached through a link; they did nothing then, silently.
- `scripts/doctor.mjs` no longer runs a program that lies in the folder it is started from, as Windows did for `gh`.
- `scripts/screenshot.mjs` keeps the screenshots it took when Windows still holds the browser's temporary folder.

Not built: a link that works while the user's machine is off.

## 0.4.0 - 2026-12-09

Plumb installs in Codex and Antigravity as well as Claude Code. Codex is untried so far.

- A manifest for each: `.codex-plugin/plugin.json` with `.agents/plugins/marketplace.json`, and
  `.antigravity-plugin/plugin.json`. All carry one version.
- The skills no longer depend on Claude Code: they find the scripts from their own folder, name the question
  dialog and the reviewer by what they do, and build the design as a local HTML file wherever Claude's artifacts
  tools are absent. `plumb:setup` gives install steps for the agent it runs in.
- `rules/design-memory.md` tells Antigravity to read `DESIGN.md` before interface work. The two
  hooks stay Claude Code only; Codex has neither the hooks nor the rule.
- The hooks configuration moved to `hooks/claude-code.json`, so no other agent reads it as its own format.
- The reviewer moved to `claude-code/agents/design-critic.md`. It is an agent in Claude Code only; elsewhere the
  skill gives its text to a read-only subagent, because Antigravity refuses an agent that names Claude's tools.

## 0.3.0 - 2026-12-09

From the first real session, a rework of an existing product, where two rounds were lost to guidance that treated
it as a new design.

- Rework path (`skills/design/rework.md`): for an existing look the skill first lists what the interface is known
  by and asks what to keep, shows counts and screenshots of the habits it found and asks whether that is what the
  user means, says what it would remove before building, and starts with the densest screen.
- The inventory pass no longer removes anything already in a product without asking, and never what the user kept.
- `scripts/tokens.mjs` prints a stylesheet's custom properties, so designs use the project's real values.
- The reviewer agent runs on a version the user has reacted to when the first draft is still a guess.
- `scripts/screenshot.mjs` takes `--name`, so two pages at one size no longer overwrite each other, and gives a
  framed narrow page longer to load.
- `seeing.md` covers design-canvas artboards and checking the live artifact version before publishing; the skill
  covers users who watch live; `implementing.md` covers comparing a built page behind a login.

## 0.2.0 - 2026-12-09

- After building, the skill looks at the rendered design at desktop and phone width and fixes what it sees, then
  keeps asking what to change until the user is happy. `scripts/screenshot.mjs` takes the pictures.
- Techniques and stack: the skill offers current techniques (generative texture, scroll-driven depth, transitions,
  motion, variable type) that fit the direction and the project's stack, looks libraries and browser features up
  before recommending them (or says a suggestion is from memory when nothing can look it up), and guides the choice of a stack in a new project.
- `plumb:setup` skill: checks what Plumb uses (Node, a browser, a browser tool, the artifacts connection, a
  documentation or search tool, Superpowers, the GitHub CLI) and installs what is missing together with the user.
- `scripts/screenshot.mjs` shows a width under 500 pixels at its true width, and `scripts/doctor.mjs` reports which
  programs are present.
- A monthly issue asks for `techniques.md` and `stack.md` to be reviewed.

## 0.1.0 - 2026-12-08

First release. Early: every trial so far was unattended, so the design conversation itself is untested.

- `plumb:design` skill: reads the project, asks what the screen is for, puts each design decision to the user with
  a recommendation, builds the design as a Claude Design artifact or a local HTML file, records the result in
  `DESIGN.md` and can implement it on request.
- `plumb:design-critic` agent: reviews a draft before the user sees it.
- Session start hook: a project with `DESIGN.md` starts each session with a note to read it.
- Colour drift hook: after an edit to a stylesheet, HTML or component file, names colours the edit added that the
  design file lacks. It runs only when `DESIGN.md` carries Plumb's format marker, and reads hex, `rgb()`, `hsl()` and
  keyword colours, not newer notations such as `oklch()`.
- `scripts/contrast.mjs`: contrast ratios for text colours on their backgrounds.
