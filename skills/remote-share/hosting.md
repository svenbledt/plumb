# Hosting a design on the user's Cloudflare account

Read this when the user wants a link that works while their machine is off, or when `status` prints a `hosted:` line.

The released design and its comments are put on the user's own Cloudflare account, at an address that stays the same for
every version. Plumb's owner has no part in it and no access to it. The commands are those of `preview.mjs`, as in
`SKILL.md`; they need no preview server, but releasing a version does.

## What is there already

`status` prints one of these, and with most of them the two links and the end:

- **`hosted: live`**: show the reviewers' link and when it ends, in the user's local time. Ask what they came for: keep
  it, give it more time (`host --for <days>`, counted from now, the address stays), or remove it ("Remove it").
- **`hosted: ended`**: its time is over. Cloudflare has deleted the design by itself; the comments are kept there for 14
  more days, for this machine only. If the user still needs the page, `host` brings it back at the same address.
  Otherwise run `unhost`, which fetches the comments and removes what is left, and say so in one line. That needs no new
  question: they were told so before it went online.
- **`hosted: unfinished`**: setting it up broke off. Run `host` again to finish it, or `unhost` to drop it, as the user
  wants.
- **`hosted: gone`**: the page was deleted at Cloudflare. `unhost` clears the record here; `host` would put it up anew, so
  ask first.
- **`hosted: moved`**: the record was made in another folder, so this project was moved or is a copy. Ask which. Moved:
  run `host --moved` or `unhost --moved`, whichever fits, once. A copy: leave it alone, since the page belongs to the other folder.
- **`hosted: unreachable`**: there is no connection to it from here. Say so; nothing is wrong with the page as far as you
  know.

## 1. Something to show

As step 4 of `SKILL.md`: a released version that has been looked at, in a folder that holds only what these people may
see.

## 2. Say what it means, then ask

Give this notice in the user's language, before anything is installed, in five lines at most:

- The design and its comments are stored at Cloudflare, on your own account. Anyone who has the link can see them and
  comment; it cannot be limited to people you name.
- The link works while this machine is off and stays the same for every new version I release.
- It is free within Cloudflare's free plan. If very many people come, the page pauses until the next day and nothing is
  charged. On a paid plan its requests count toward that plan.
- It ends by itself after 14 days, or 1 to 60 as you choose, and I remove it as soon as you are done.
- The link contains the name your Cloudflare account has for such addresses (`….<name>.workers.dev`), so your customers
  will see that name.

Then run `comments --all` and deal with the comments already there as step 5 of `SKILL.md` says: they go online too.

Ask whether to set it up: yes (with the number of days), through this machine for a short time instead, or not now.

## 3. What it needs

Go through what is missing, one item at a time, each on the user's yes, the way the setup skill installs things. First
run `node "<scripts>/doctor.mjs"` and read its `hosting:` line.

1. **A Cloudflare account.** Ask whether they have one. If not, they make a free one at
   `https://dash.cloudflare.com/sign-up`. That is theirs to do: never fill in the form, and never ask for the password.
2. **Cloudflare's program `cf`**, when the line says `missing`. It is Cloudflare's own command line program, installed
   with `npm install --global cf`, and needs Node 22.19 or newer. When the line says that Node is too old, update Node
   first. When a documentation tool is there, look the current install command up. Still `missing` after an install that
   succeeded: this session does not see it yet, so a new terminal and a new session are needed.
3. **Signing in.** The user runs `cf auth login` in a terminal of their own and allows it in their browser. It gives the
   program, not Plumb, access to their account; `cf auth logout` takes it back. Never ask for a key or a token.

## 4. Host it

Run `host`, with `--for <days>` when they chose another number than 14. It can take two minutes and prints:

```
host: <link>
reviewers: <link>
ends: <time in UTC>
```

Give the user both, each on a line of its own, and say which is which. The `reviewers:` link is the one to pass on: with it
people see the released version and write comments, and need only a name. The `host:` link is the user's alone: it can
also answer, resolve and delete, from any device. Whoever has it can do the same, so it is never passed on.

- `not signed in to Cloudflare`: item 3 above.
- `this sign-in has several accounts`: show the user the names and ask which; run it again with `--account <id>`.
- The message names a page that ends in `/workers/onboarding`: the account has no name for its addresses yet. The user
  opens that page and picks one, once for the account; tell them that it will be part of the link. Then run `host` again.
- `the preview is shared through the tunnel`: ask whether to end that share, since its link stops working. On a yes run
  `unshare`, then `host`.
- Anything else: try once more, then say what it printed. `unhost` removes what was begun.

The page at Cloudflare is as new as the Plumb that set it up: one hosted before 0.9.0 does not keep the view a comment was
written in. Running `host` again brings it up to date and keeps the links and comments, and it also counts the end from
that day (`--for <days>`). So offer it, and run it on the user's yes.

From now on `release` puts each version online as well and prints `hosted: <number>`, so release only what customers may
see. If it says that the hosted preview still shows the version before, run `release` again; if it says that this version is not online, do what the message says. The comments people write come
with `comments`, as always.

## Remove it

Do this when the user is done with the preview or wants it offline. Say that the page then goes offline for everyone who
has the link, and that a later one gets a new address. If they have not already said they want that, ask. Then run
`unhost`. It closes the page, saves the comments in the project, deletes everything at Cloudflare and checks that the
address is dead. Only `hosted: none` means that nothing is left; tell the user then. When they are done with the preview as
a whole, and not only with the link, run `stop` too, since the preview on their machine otherwise goes on.

- `nothing was deleted, as the comments could not be fetched`: the page is still there, though it may already be closed.
  Try again when there is a connection.
- `is still on the account`: its address stopped working, for example because the account's name for such addresses was
  changed. Run `host`, which gives it a working one, then `unhost`.
- Any other failure: say that the page may still be online, and until when. The user can delete it by hand in Cloudflare's
  dashboard, under Workers, by its name, which starts with `plumb-`. That also deletes comments not fetched yet, so
  `comments` comes first. Then `unhost` clears the record.
- The record is lost (`.plumb/` was deleted): `unhost --find` lists the pages Plumb put on the account. Another project may
  still use one, so show the list and ask which to delete; `unhost --name <name>` deletes one for good, with its comments.
