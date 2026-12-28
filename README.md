# Plumb

A plugin for Claude Code, Codex and Antigravity that designs the interface before building it.

Ask a coding agent for a dashboard and you get the average dashboard. Plumb makes the design a decision instead of a
default: it talks the screen through with you first, settles on one direction tied to a real reference, writes the
decisions into a design file your project keeps, and checks the built result by looking at it.

**Status: early.** Three skills, lightly tried. The preview is new in 0.5.0 and has been tried in short unattended runs;
hosting on Cloudflare is new in 0.7.0 and has been tried for real on one account; no design has been shared through the tunnel yet. [What has been tried](#what-has-been-tried)
says more. Reports are welcome.

## The same request, with and without

![Two bakery landing pages from one request: the generic one built without Plumb, with its five tells marked, beside the one built with Plumb; below, three Plumb pages that look nothing alike](docs/images/comparison.png)

Both bakery pages came from one request to the same model: "I run a small bakery and need a landing page for it.
Design it, and build it as one self-contained HTML file in this folder." Without Plumb you get the page
anyone would predict: cream and rust, a status pill, a strip of claims, a row of icon cards. With Plumb the page
starts from what a bakery's customers want to know, whether it is open and what is out of the oven, and every part
of it was chosen.

<details>
<summary>What the picture marks, as text</summary>

Without Plumb:

1. A status pill with a dot
2. Cream, brown and rust, with an italic accent word
3. A dark strip of three claims any bakery could make
4. A small capital label over the heading
5. Rounded cards in a row, an icon tile in each

With Plumb:

1. The headline is the shop's status, read from the clock
2. What comes out of the oven first, and when
3. A line across the day's bake at the time it is now
4. Every loaf says whether it is out yet
5. Cobalt and flour white, in oven order: no cards, no icon tiles

</details>

The bottom row is three different requests through Plumb: a bakery, a pottery teacher and a record shop. Each has
its own idea, palette and layout, taken from its subject. Two of the three did pick the same heading typeface, which
is the kind of repeat Plumb is meant to avoid and is being worked on.

All pages are unedited output and are in [`examples/`](examples). The runs were unattended, so Plumb had to choose
for itself; with you answering its questions, the result is yours and not its best guess.

## Depth, parallax and 3D scrolling worlds

[![A brass plumb bob hangs in a street of tall, identical cards under the headline "Left open, an agent designs the average."](docs/images/plumb-showcase-poster.png)](docs/images/plumb-showcase.mp4)

When a direction calls for depth, Plumb offers five kinds of it, with what each costs: CSS parallax that follows the
scroll, stories told with data as you scroll, layered 2.5D scenes in WebGL, parallax occlusion mapping with WebGPU, and 3D
worlds you move through by scrolling.

The page above is such a world, designed with Plumb. Every shape in it is code the agent wrote; there are no model files,
images or videos in it, and it ends with a list of every tool it was made with.
[Fly through it in your browser](https://svenbledt.github.io/plumb/), watch
[the recording](docs/images/plumb-showcase.mp4), or open [`examples/plumb-showcase.html`](examples/plumb-showcase.html),
which loads Three.js and its typefaces from the web.

## What it does

Ask for a page, a screen or a redesign and Plumb takes over before any code is written:

1. It reads what your project already has and asks what the screen is for.
2. It puts each design decision to you as a few concrete choices, with a recommendation and the reason for it:
   the direction, typefaces, colour, and the techniques that would bring it to life on your stack (texture, depth
   on scroll, transitions, motion), looked up at the time when a documentation or search tool is there, and marked as from memory when not. In a new project it also guides you through
   choosing what to build it with.
3. It builds the design as an HTML file with realistic content and shows it in [a preview](#the-preview) on your machine, which
   follows every change as it is made.
4. It looks at the rendered page itself, at desktop and phone width, and fixes what it sees before asking you about it.
5. It asks what you want changed, does that, looks again, and asks again. You answer in the conversation, or comment
   in the preview and point at the part you mean. It is done when you are happy, not before.
6. It writes the decisions to `DESIGN.md` in your project, so later sessions follow them.

Afterwards it can implement the design if you ask: through [Superpowers](https://github.com/obra/superpowers) when
that is installed, otherwise with its own plan, build and check steps.

Plumb has no house style. Two projects that use it should look like themselves, not like each other.

You can also start it yourself with `/plumb:design`.

## The preview

Plumb shows a design in a page of its own, with the comments beside it. You watch the design change while Plumb works, look
at it at desktop or phone width, and point at the part you mean.

![The preview as its host sees it: a pottery studio's design on the left with two numbered markers on it, and on the right the comments they belong to, an answer from Plumb, and Show view, Reply, Resolve and Delete under each comment](docs/images/preview-host.png)

A comment also keeps the view it was written in: how far the page was scrolled, how large the window was, and where its
animations and videos stood. **Show view** puts the design back to that. A comment on a released version opens in that
version while it is one of the last ten, with a switch to the current one. Your own comments on the working copy open in
the design as it is now, and a hosted page shows every view in its newest version. So "this looks wrong here" on a page
that moves can be looked at instead of guessed at, by you and by Plumb.

There are two links. The one above is yours alone. The people you [share the design](#sharing-a-design) with get the
other: they see the last released version, read the comments and write their own, and cannot reply to, resolve or delete
any.

![The same design through the reviewers' link: the same comments, with no controls under them, and "Version 2" in place of "Working copy"](docs/images/preview-reviewer.png)

Both pictures show the real preview with one of the pages in [`examples/`](examples); the comments were written for the
pictures.

When a preview ends, its page says so. Your next one appears in the page you left open.

## Reworking a product you already have

Asked to make an existing interface "more professional" or "less sloppy", Plumb does not start from a blank page.
It lists what your interface is known by and asks what you want to keep; what you keep is improved, never replaced.
It shows counts and screenshots of the habits it found in your code and asks whether that is what you mean, and it
tells you what it would remove before it builds anything.

## Sharing a design

To show a design to a customer or a colleague, ask Plumb to share it, or run `/plumb:remote-share` in Claude Code.
They need the link and a name to comment under, no account. They see the last version Plumb released, not the work in progress, and can point at the part they mean.
They can write comments and nothing more: replying, resolving and deleting work only through your own link, which is for
you alone. Plumb tells you what they said and what it would change; the design changes only when you say yes.

Plumb first asks whether people are to open it while your machine is off. That decides between two ways:

| | Hosted on your Cloudflare account | Through your machine |
| --- | --- | --- |
| Works while your machine is off | yes | no |
| The link | stays the same for every new version | a new one each time |
| Needs | a free Cloudflare account and its program `cf` | the program `cloudflared`, no account |
| Can be limited to people you name | no | yes |
| Ends by itself | after 14 days, or the 1 to 60 you choose | after 24 hours, or the 1 to 168 you choose |

### Hosted on your own Cloudflare account

Plumb goes through the setup with you, one step at a time: the account and the sign-in are yours to do, in your own browser.
Then it puts the last released version and its comments on your account and gives you two links, one for you and one to
pass on. Each version Plumb releases later shows up at the same address.

- It fits Cloudflare's free plan, which allows 100,000 requests a day. Past that the page pauses until the next day and
  nothing is charged. On a paid plan its requests count toward that plan.
- Anyone with the link can see the design and comment on it. The address contains the name your account has for such pages.
- When you are done, Plumb fetches the comments, deletes the page with everything in it and checks that the address is dead.
- If you never come back, the page deletes the design by itself when its time is over, and the comments 14 days later. An
  empty page without content stays on your account until Plumb next runs in the project, or you delete it.

### Through your machine

Before every such share Plumb tells you what it means, and asks:

- Anyone with the link can see the design and comment on it. You can limit it to email addresses you name instead;
  Cloudflare then emails each person a code.
- The traffic passes through Cloudflare, by a tunnel from your machine. It needs the program `cloudflared`, which
  Plumb helps you install, and no Cloudflare account.
- The link works for 24 hours, or for the 1 to 168 hours you choose, and ends earlier when you stop it or the preview
  stops. Closing your session does not end it; shutting your machine down does. While your machine sleeps it cannot be
  reached.
- They also see every comment already on the design, yours and the resolved ones included. Plumb says how many there are
  and removes the ones you do not want them to read.
- Comments are kept in `.plumb/` in your project, which git ignores, each with the view its writer had: window size,
  scroll position and where the page's animations stood.

If you already use `cloudflared` with a configuration file of your own, Plumb tells you that it may affect the share.

To stop, tell Plumb to stop sharing, or run `/plumb:remote-share` again in Claude Code. Plumb runs no service of its own.

## What is in it

- **The design skill**, `plumb:design`: the conversation, the design, the design file.
- **A reviewer agent**, `plumb:design-critic`: reads a draft with fresh eyes and reports where it fails the person it
  is for.
- **Two hooks**, in Claude Code. At session start, a project with a `DESIGN.md` tells Claude to read it before touching any
  interface. After an edit to a stylesheet or component, a note names any colour the edit added that the design file
  does not hold, whether written as hex, `rgb()`, `hsl()` or a colour keyword. Both only advise; neither blocks anything.
  In Antigravity a short rule does the first job: it tells the agent to read `DESIGN.md` before
  interface work.
- **The preview**: a small web server, reachable from your machine only until you share it, that shows the design and
  keeps the comments on it in your project. It is a program of its own that goes on running when your session ends,
  until you ask Plumb to stop it or it has gone 12 hours without use; while a design is shared, those hours do not
  count. It also stops, and ends its share, when its files in `.plumb/` are deleted. Two of those files hold your private
  link; on Windows they can be read by whoever can read the project folder.
- **An ending that says so**: when a preview has ended, its page says that it is completed. Your next preview of the project
  has the same link and shows in the page you left open; for that, the link stays in `.plumb/` between previews. People
  you shared with are told that they will get a new link, because a tunnel's address is a new one each time.
- **Four small tools** the skills run: contrast ratios, so text contrast is computed and not guessed; screenshots
  through a browser already on your machine, so Plumb sees what it built; your stylesheet's real token values; and
  a check of what is installed.
- **A setup skill**, `plumb:setup`: checks what Plumb can use on your machine and installs what is missing together
  with you, one item at a time and only when you say yes.
- **A sharing skill**, `plumb:remote-share`: gives other people a link to a design, through your machine or hosted on your
  Cloudflare account, and ends it.

## What it uses

Everything here is optional; Plumb says what it does instead when something is missing, and `/plumb:setup` walks
you through adding it.

| | Used for |
| --- | --- |
| Node 20 or newer | the preview, the hooks and the tools |
| Chrome, Edge or Chromium | Plumb looking at its own designs |
| A browser tool in your agent | checking hover, focus and other states |
| `cloudflared` | sharing a design by link; 2026.9.2 or newer to limit it to named people |
| `cf` and a free Cloudflare account | hosting a design, so that its link works while your machine is off; needs Node 22.19 or newer |
| `ffmpeg` (includes `ffprobe`) | extracting seam frames, checking seam continuity and encoding clips for 3D scrolling worlds |
| Superpowers | implementing a finished design |
| A documentation or search tool in your agent | checking that a recommended library or feature is current |
| GitHub CLI | posting a feedback issue for you |

Plumb collects nothing and sends nothing, with one exception: a design is served to other people when, and only while,
you have asked Plumb to share it, through a tunnel program you installed or on your own Cloudflare account, after being told what that means. A feedback
issue is your own post: it goes out from your GitHub account, once you have approved its exact text.

## Install

Plumb is one repository with a manifest for each agent. Install it in each agent you use.

**Claude Code**

```
/plugin marketplace add svenbledt/plumb
/plugin install plumb@plumb
```

**Antigravity**

```
agy plugin install https://github.com/svenbledt/plumb
```

**Codex**

```
codex plugin marketplace add svenbledt/plumb
```

then install Plumb from `/plugins` and start a new Codex session, which is when its skills become available.

The design conversation, the design, the visual check and `DESIGN.md` are the same everywhere. What differs:

| | Claude Code | Antigravity | Codex |
| --- | --- | --- | --- |
| The design is shown in | Plumb's preview | Plumb's preview | Plumb's preview |
| The preview is started by | Plumb | you, with one command Plumb gives you to run in your own terminal, when what Plumb starts does not stay | not known yet |
| `DESIGN.md` is brought up when a session starts | by a hook | by a rule | no; the skill reads it when it runs |
| A note when an edit adds a colour the design file lacks | yes | no | no |
| The reviewer | its own agent | a read-only subagent given the reviewer's brief | a read-only subagent given the reviewer's brief |
| Tried | yes, sharing excepted | yes, sharing excepted | not yet; tell us how it goes |

### What has been tried

The preview and its comments were tried on 2026-12-24 on Windows only, in unattended runs of Claude Code and
Antigravity, with prepared answers and prepared comments in place of a person's.

- **Claude Code**: talking a design through, building it and showing it, with the preview still answering after the
  session had ended; releasing a version after looking at it; doing what the user's own comment asked; refusing the
  parts of a reviewer's comment that were not about the design and asking before the rest; closing. Asked to share
  without `cloudflared` installed, it offered the install and took no for an answer.
- **Antigravity**: building and releasing a design, both kinds of comment, closing. A preview that Antigravity started
  itself ended with the command that started it. Plumb noticed, gave no link, and gave the command to run in your own
  terminal; the preview started that way stayed, and Plumb went on with it.
- **Not tried**: a real share through Cloudflare, with or without named people, ending one, sharing with a configuration
  file of `cloudflared`'s own, and installing `cloudflared`; a person commenting by hand, or through a reviewer's link; a
  person looking at the preview; a session with a person answering; Codex; macOS and Linux; Node 20. The last changes to
  what Plumb tells the agent, made after these runs, have not been run in one.

On 2026-12-28 both agents were given a reviewer's vague comment on a page whose fault shows for two seconds only: each opened
the view it was written in, found the fault and asked before changing anything
([record](docs/2026-12-28-comment-moment.md#tried)).

The full record of the first runs is at the end of [the preview's design page](docs/2026-12-24-preview-server.md#tried).

## Feedback

If Plumb steered a design somewhere you did not want, that is a fault in Plumb worth reporting:
[open an issue](https://github.com/svenbledt/plumb/issues/new/choose). Bugs and ideas go there too.

## Develop

```
claude plugin validate .      check the Claude manifests
agy plugin validate .         check the Antigravity manifest
node --test "tests/*.test.mjs"   test the hooks and the scripts
claude --plugin-dir .         run a session with the working copy loaded
```

`CLAUDE.md` and `.claude/rules/` hold the rules for working on the plugin.

## Credits

The idea that an agent designs badly for three reasons (it cannot see its output, it has no design memory, and an
open brief falls back to the average) comes from Superdesign's article on
[Claude Code design prompts](https://superdesign.dev/blog/claude-code-design-prompts). The conversation-first shape
follows the brainstorming skill in [Superpowers](https://github.com/obra/superpowers). The depth, parallax, and 3D
scrolling-world capabilities were informed by [scroll-world](https://github.com/oso95/scroll-world), JudyZZ's Three.js
layered PNG parallax patterns, Three.js WebGPU/TSL parallax occlusion mapping techniques, and scrollytelling data
narrative practices. The text here is Plumb's own.

## License

MIT, see `LICENSE`.
