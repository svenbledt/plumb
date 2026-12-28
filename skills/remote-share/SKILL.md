---
name: remote-share
description: Use when the user wants to show a design to someone else by link, such as a customer or a colleague, wants other people to comment on it, wants a design hosted or online, asks whether or until when a design is shared, or wants to stop sharing it.
---

# Sharing a design by link

This gives people elsewhere a link to the design's released version, where they can look and comment. There are two ways:
through a tunnel from the user's machine, for a short time, which this file describes; or hosted on the user's own
Cloudflare account, which works with the machine off and is in `hosting.md`. Either puts the design on the internet, so
nothing is shared before the user has been told what that means and has said yes, every time.

The commands are `node "<scripts>/preview.mjs" <command>`, where `<scripts>` is the plugin's `scripts` folder,
`../../scripts` from the folder this file is in. Run them from the project's root. Read `../design/preview.md` first: it
says how the preview is started, what its exit codes mean and what may be in the design folder. Where a step asks the
user something, use the question dialog when your session has one, otherwise plain text. If Node is missing, use the
setup skill first (`plumb:setup` in Claude Code, `setup` in other agents, else `../setup/SKILL.md`).

## 1. What is there

Run `status` and go by what it prints, since some shells do not pass its exit code on. If there is a `hosted:` line, the
design is hosted: read `hosting.md` and go on there. `no preview server is
running` (exit code 3) and `share: none` both mean that no preview is sharing this design, with two exceptions:

- The user started the server in their own terminal and you could never reach it, or `status` says `this session may
  not connect to the preview server`. Then you cannot tell from here. Give the user
  `node "<scripts>/preview.mjs" status --project "<project root>"` to run in a terminal of their own, or the same with
  `unshare` if they want to stop sharing, go by what it prints, and stop here: you cannot share from this session.
- A server was killed and not stopped, by you, by the user or by a crash. Its tunnel program (`cloudflared`) can go on
  sharing, and the old link then leads to whatever answers on that port next. Look for a `cloudflared` process with
  `tunnel --url http://127.0.0.1:` in its command line: `ps ax -o pid,args` lists them on Linux and macOS, and
  `Get-CimInstance Win32_Process -Filter "Name='cloudflared.exe'" | Select-Object ProcessId, CommandLine` in PowerShell
  on Windows. If there is one, ask the user before you end it, as it may be another project's share: `kill <pid>`, or
  `taskkill /PID <pid> /T /F` on Windows.

Otherwise go on with step 2, or, if the user only wanted to stop sharing or to know, say so and stop here.

If a link is shown and the user wants to stop sharing, run `unshare`. When it prints `share: none`, the link is dead,
and a page that somebody still has open says that the preview is completed and that a new one comes with a new link.
If it says the tunnel program did not stop, the link may still be open: tell the user so, and run `stop`. After
`unshare` the preview itself goes on; when the design is finished and only the share kept it running, run `stop`
instead, which ends both.

Otherwise show the link and when it ends, from the `ends:` line (it is in UTC; give the user local time). Then ask:
keep it as it is, stop sharing, or share again with a new limit. Recommend the one that fits what they came for.
Sharing again is `unshare` and then steps 3 to 6; it gives a new link, and the old one stops working.

## 2. Which way

Find out whether the people who get the link are to open it while this machine is off, or over several days. If the user
has not said, ask that one question, with these options, the one that fits what they told you first and recommended:

- **Hosted on your own Cloudflare account**: one link that works day and night and stays the same for each new version;
  free, but it needs a Cloudflare account and a few minutes to set up once. Fits customers who look when they have time.
- **Through this machine, for a day or so**: ready in a minute and needs no account, but works only while this machine is on,
  and each share has a new link. Fits a call or a colleague. For a confidential design it is the only one that can be limited to
  people you name.
- **Not now**: nothing is shared.

Hosted: go on in `hosting.md`. Through this machine: go on here.

## 3. The tunnel program

Run `node "<scripts>/doctor.mjs"` and read its `tunnel:` line. If it says `missing`, install the program together with
the user the way the setup skill does (its sections "Install what is missing, together" and "The tunnel program"): say
what it is, a small Cloudflare program that gives a page on this machine a temporary public address, with no account;
show the exact command for their system; ask; run it on their yes; run the doctor again. Looking something up first
(whether the package exists, what its documentation says) needs no yes, as long as it installs nothing and sends nothing
about the user's project. Whatever installs, changes the system or needs administrator rights waits for the yes.

- Still `missing` right after an install that succeeded: this session does not see the new program yet. Say that a new
  terminal and a new session are needed, and that they can ask to share again there. Do not install it twice.
- If the user declines, say that the design can still be shown on this machine, and stop here.
- The line ends with `a cloudflared configuration file exists (<path>) and may affect sharing`: tell the user so in one
  sentence, with the path, and go on. The file is theirs, so leave it as it is.

## 4. Something to show

If no server runs, start one as `preview.md` says, and let `status` confirm it, in a new tool call of its own and never
joined to `serve`, before you go on to the notice and the question. If your agent ends what it starts, the user runs the
server from their own terminal, and the share lives as long as that server does. If you cannot reach that server either
(`status` still says `no preview server is running`, or says `this session may not connect to the preview server`), you
cannot share from this session: say so and stop here. Reviewers see the last release only, so `release: 0`
means they would see nothing.

Release the current version if it has been looked at. If it has not, or you cannot tell, look at it first as
`../design/seeing.md` describes; if something is broken, tell the user and let them decide before it is released.
Everything in the design folder is released, so check that it holds only what these people may see, and name the
screens to the user when there is more than one.

## 5. Say what it means, then ask

Before every share, give this notice in the user's language, in five lines at most:

- The design can be seen and commented on from the internet, by anyone who has the link or, if you prefer, only by the
  people you name, after a code Cloudflare emails them.
- The traffic passes through Cloudflare.
- It ends after 24 hours, or sooner when you ask me to stop it. Closing this session does not end it; shutting this
  machine down does, and while it sleeps the link cannot be reached.
- They also see every comment already made on the design, your own and the resolved ones included.
- Comments are kept in `.plumb/` in your project, which git ignores, each with the view its writer had: window size,
  scroll position and where the page's animations stood.

Then run `comments --all`. If it prints any, say how many there are and ask whether to leave them, remove them all, or
remove some, and recommend one by whether they hold anything these people should not read. On the user's word run
`remove <id>` for each, which deletes it and its replies for good; resolving does not hide a comment. If it prints
`no comments`, leave this out.

After that ask, with these options:

- **Share by link**: reviewers need only a name. Recommended for most designs.
- **Share with named email addresses only**: each person needs the code Cloudflare emails them, so Cloudflare is given
  their addresses. Recommended first when the user has called the design confidential.
- **Not now**: nothing is shared.

Leave the second option out, here and in the notice, when the doctor says the program is too old for it. Say why it
is missing and that updating the program brings it; for a confidential design, recommend updating before sharing.

If the user wants another time limit, `--for <hours>` takes 1 to 168; say that number in the notice instead of 24.

## 6. Share

Run `share`, adding `--allow <email>` once per person when they chose named addresses; ask for the addresses, never
guess them. When a documentation tool is there, first look up how Cloudflare's quick tunnels take `--allowed-mail`, the
flag that `--allow` passes on. If the documentation asks for another form of address or a newer version, follow it. If
the flag has been renamed or removed, `--allow` cannot work: tell the user, and offer the plain link or not now.

`share` can take half a minute and prints:

```
share: <link>
ends: <time in UTC>
```

Give the user the `share:` link on a line of its own to pass on, with the end in their local time. Say that reviewers
type a name and need no account, or, with named addresses, that they get the code by email first. The owner link from
`status` is the user's alone and is never the one to pass on.

- `no tunnel program found` (exit code 2) although the doctor finds the program: the server was started before the
  install. Run `stop`, start it again as `preview.md` says, give the user the owner link it prints, and run `share` again.
- `share failed`: try once more. If it fails again, stop and say what may be behind it: the network may block the
  tunnel or, with `--allow`, the program may not know the flag, above all when the doctor said `version unknown`.
  Updating the program settles the second. Do not fall back to the plain link without asking.
- `share` may print the line about a cloudflared configuration file once more; it shares all the same. If you have not
  told the user about the file yet, do so now. If the share link then does not open the design, say that this file is
  the likely cause, and that they can move it aside and share again.

## Where this stops

This skill does not change the design. Reading and answering the comments is part of the design skill, in the
"Comments" section of `../design/preview.md`: say that you will look at them when the user tells you someone has
commented.
