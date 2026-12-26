# A preview hosted on the user's Cloudflare account

Status: approved by the owner 2026-12-26, for version 0.7.0. Lines marked *(call)* were filled in by the author. This is approach C of
`2026-12-24-preview-server.md`, with Cloudflare as the host.

## Intent

A share through the tunnel has a new address each time and works only while the user's machine is on. A customer who
opens the link in the evening, or next week, finds nothing. A hosted preview has one address that stays, without the
machine and without costs for Plumb's owner: it runs on the user's own Cloudflare account, inside its free plan.

## Decided by the owner (2026-12-26)

- Hosting uses the user's own Cloudflare account. Plumb's owner pays for nothing and runs nothing.
- Plumb first asks whether the user needs to show the preview to customers publicly. Only then does it recommend this and
  guide them through the setup.
- A page at Cloudflare that works with the user's machine off, not a permanent tunnel to it.
- When the user is done with the preview, what was hosted is removed, so that nothing stays up that nobody needs.
- Two links: the host's and the reviewers'. Only the host's can reply, resolve and delete; reviewers write comments.

## Goals and non-goals

- Goals: one address over the life of a preview; the same page and comments as today; a removal that is complete, checked,
  and happens in the end even if the user never comes back.
- Not in it: the user's own domain; limiting it to named people (the tunnel's `--allow` stays the way for a confidential
  design, since Cloudflare's own access check needs a Zero Trust sign-up); hosts other than Cloudflare; the finished
  website, which is not what this hosts; the live working copy, since the host's hosted page shows releases too.
- Must not happen: a deletion that loses comments the user has not got; a hosted page the user has forgotten; a cost the
  user was not told of; a design online before the user's yes.

## Approaches

- **One Worker with one Durable Object (proposed).** The object keeps the released files and the comments. Releases go up
  through the page's own host address, so Cloudflare's program is needed only to set up and to remove. One thing to
  delete, and the object can wipe itself at the end date with nobody's machine on.
- **A Worker with static files and a D1 database.** File requests would cost no quota, but every release is a deploy, two
  things have to be deleted, and at the end date the files would stay online.
- **A tunnel with a fixed address.** Needs a domain and the user's machine. The owner chose against it.

## How it works

### The commands

| Command | What it does |
| --- | --- |
| `host [--for <days>]` | sets the hosted preview up, uploads the last release, prints `host:`, `reviewers:` and `ends:`; run again, it moves the end and keeps the address |
| `unhost` | saves the comments, deletes everything at Cloudflare, checks that the address is dead, prints `hosted: none` |
| `unhost --find` | lists the `plumb-` Workers of the account, for a record that was lost; the user says which to delete |

`release` also uploads when a preview is hosted, and does not move the end. `status` shows the hosted links and the end.
`host`, `unhost`, `status` and the comment commands work without a local server. `stop` ends the local server only, since
the skills also use it to restart one; it prints that the hosted page stays. `share` refuses while a preview is hosted, and
the other way round, so that there is one reviewers' link at a time *(call)*.

### At Cloudflare

- A Worker named `plumb-<8 random characters>`, at `https://<name>.<the user's subdomain>.workers.dev`. The name says nothing
  about the project, as addresses of Workers can be looked up.
- It serves the page of `preview-page.mjs` in a hosted mode (how often it asks, what it says at the end), behind the two
  links: `/o/<secret>/` for the host and `/r/<secret>/` for reviewers.
- The design's own files come from a third, read-only address, `/f/<secret>/`. A design runs scripts and can read where it
  was loaded from. Locally the host's link is of no use from outside; at Cloudflare it would be, so a design must never see
  it. Uploads and the agent's calls use a key of their own that no browser ever gets.
- Files have the headers they have locally, the sandbox included. Everything else answers 404, and nothing is to be indexed.
- The object keeps the last release only, in parts of at most 1 MB, and the comments in the format of the comment files.
- The limits on comments, their length and 20 posts a minute are the local ones. A release may be 100 MB at most *(call)*.
- The Worker's code is plain JavaScript in `scripts/` with nothing to install. The rules for comments move from
  `preview-store.mjs` into a module without file access that both sides use, so that they exist once.

### Comments

While a preview is hosted, its comments live at Cloudflare. `comments` first fetches them into `.plumb/comments/`, and
`reply`, `resolve` and `remove` go to the hosted page. The local page shows the same ones: its server passes the calls on.
Without a connection the commands say so and show the last copy *(call)*.

Before the first upload the user is told how many comments there are and may have them removed, as before a share; the
rest go up. A fetch merges by id: the hosted state of a comment wins, and one that exists only locally stays. The record in
`.plumb/hosting.json` holds the ids that were online, so that a comment deleted on the hosted page is deleted locally too
and does not count as a local one. The user's
comment on a screen that is not released yet stays local and goes up with the release that brings the screen.

### The free plan

100,000 requests a day for the account's Workers. The hosted page asks for news every 15 seconds, in place of the local
1.5, and not at all while its tab is hidden, so a page looked at for eight hours asks about 1,900 times. Past the limit the page is unavailable until
midnight UTC and nothing is charged. On a paid plan the requests count toward that plan; the skill says so.

### The end

- **The user is done.** Closing the work in the design skill runs `unhost` and then `stop`. The question whether the user is
  done says that the hosted page goes offline for everyone who has the link. `unhost` fetches the comments, deletes the
  Worker with its storage, and asks the address until it no longer answers as Plumb's. If the comments cannot be fetched,
  it deletes nothing and says so. The skill also looks for a hosted page when no local server runs.
- **The end date.** 14 days unless the user picks 1 to 60 *(call)*. The page then deletes the design by itself, on time and
  with nobody's machine on, and says that the preview is completed. The comments stay for 14 more days, out of reach of both
  links, so that the user can still fetch them, and are then deleted too *(call)*.
- **What the end date leaves.** An empty Worker, with no design and no comments, and at no cost: a Worker cannot delete
  itself. The next run of any of Plumb's skills in the project removes it. If the user never comes back it stays, empty.
- **A deletion that fails** (no connection, signed out) is an error in one line. The record stays, `status` goes on showing
  the page, and the skill tells the user how to delete it in Cloudflare's dashboard.
- An open page says what is true: while the address exists, that the next version shows up there; once it is removed, that
  a new link will come.

### In the user's project

`.plumb/hosting.json`: the Worker's name, the address, the Cloudflare account's id, the secrets, the upload key, the end. Readable by the user only and ignored by
git. It holds no Cloudflare key: Cloudflare's program keeps the sign-in itself. A record that was made in another folder
(the project was moved or copied) is shown and not dropped, because a page may be online behind it; the skill asks before
it uses or deletes that one. When the sign-in covers several accounts, the user picks one.

### Guiding the user (`plumb:remote-share`)

1. Asks whether customers need to open the design when this machine is off, or over several days. A no leads to the tunnel
   as today, or to no sharing at all.
2. On a yes, recommends hosting and says in five lines what it means: the design and the comments are stored at Cloudflare
   on their account; anyone with the link can see it; it is free within the limits; when it ends; that Plumb removes it.
3. Walks through what is missing, one item at a time and each on a yes: a free Cloudflare account (the user makes it), the
   program `cf` (`npm install --global cf`), signing in (`cf auth login`, in the browser, by the user).
4. Runs `host` on the user's yes and gives the two links, saying which one is to pass on.

`plumb:setup` and `scripts/doctor.mjs` list `cf` as an optional item.

## Also changes

`releases.md` and `README.md`: the exception to "sends nothing" gains hosting, on the user's own account and at their
request. `hooks.md`: a script may start `cf`. On Windows npm
installs it as a `.cmd` file, which `on-path.mjs` rightly does not start; the script finds the package's own entry file and
starts that with Node, after checking that it is Cloudflare's. Version 0.7.0.

## Before it is called done

- Tests against a stand-in for Cloudflare's storage and program, with no network.
- One real run on a Cloudflare account, with its owner present: set up, open the reviewers' link on a phone, comment,
  fetch, reply, release again, remove, and see in the dashboard that nothing is left.
- How `cf deploy` takes a Worker without a build step is looked up and tried while building.

## Built and tried (2026-12-26)

- `cf` 1.4.0 deploys a folder in the form its own build leaves (`.cloudflare/output/v1`) with `deploy --prebuilt`, so Plumb
  writes that folder itself and nothing is built. The keys go in through `--secrets-file`, never on a command line.
- `previewUrls` is off: with it, Cloudflare gives each version a second public address.
- `unhost` first closes the page and then fetches the comments, or one written in between would be lost.
- An account without a name for its `workers.dev` addresses cannot deploy until its owner picks one in the dashboard. That name
  is part of the link, which the user is told before anything goes online.
- One real run on a Cloudflare account, on Windows with Node 24.21.0, with a made-up design: set up in 12 seconds; both links
  opened in a browser; a reviewer's comment fetched, answered and resolved; a second release; the end moved close, after
  which the design was gone and the page said so; brought back at the same address; a last comment saved by `unhost`; the
  Worker gone, the address dead and the account's other Workers unchanged.
- A second real run for what a review found: the page's code replaced while it was live, with the address and a comment kept;
  the Worker deleted by hand, after which `host` put it up again with its comments; removal.
- The skill in unattended sessions: in Claude Code a vague request (it asked and put nothing online), hosting for three days,
  and, in a new session, removing the page with a last comment saved; in Antigravity a request (it explained and asked).
- Not tried: the link on a phone; an account that is new, has several members or is on another plan; signing in with a
  person; macOS and Linux; a design near the limits.
