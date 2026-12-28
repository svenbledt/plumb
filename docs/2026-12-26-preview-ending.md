# How a preview ends

Status: approved by the owner 2026-12-26, built for version 0.6.0. It adds to `2026-12-24-preview-server.md`.

## Intent

A preview that ended left its page showing the last design under "The preview is not answering. It may have been stopped.
Trying again." That reads as a fault. The page should close properly and say what comes next, and what it says must be
true: until now every start made a new link, so an open page never found the next preview.

## Decided by the owner

- The owner's page ends with: "For now, this preview is completed. If a new one is needed for review, it'll show up here."
- The reviewers' page ends with: "For now, this preview is completed. If a new one is needed for review, you'll get a new
  link." A quick tunnel has a new address for every share, so their page cannot come back.
- The next preview of a project opens at the same owner's link, in the page that is still open.

## Approaches

- **The page concludes it from the silence (picked).** It covers a stop, a crash, the idle limit and a tab in the
  background alike. A machine that sleeps looks the same as an end; the page recovers when the preview answers again.
- **The server announces its end.** Exact, but every stop would wait for the pages to ask, and a tab in the background,
  which asks once a minute, would miss it.
- **The message alone, with no lasting link.** The owner's sentence would be untrue.

## How it works

- For the first 10 seconds without an answer the page shows the "not answering" line, as before. Then the message
  covers the page, which goes on asking every 5 seconds. Nothing under it is taken away: a half-written comment is there
  when the preview returns.
- Every server names its run in `api/state`. A page that meets another run loads the design again, since revision numbers
  start over.
- Since 0.9.1 it also names its page, by a stamp made from the page itself. A tab that was open while Plumb was updated
  meets another stamp and reloads, once for each page, and never while something is being written in it.
- `.plumb/link.json` keeps the port and the owner's secret when a server ends. The next one takes both, unless `--port`
  names another port or the port is taken; then the link is a new one, secret included, because an open page may have
  sent the old secret to whatever holds the port now.
- The file also names the `.plumb` folder it was made in, by the number the file system gave it, so a copied or cloned
  project never starts with a link that somebody else knows or a second copy uses.
- A server is told from another by its secret and its process id together, as two runs can now have the same secret.

## Scrollbars

Asked for by the owner while this was built. The preview's scrollbars are in its own greys. The one of the design's window
belongs to the design's document but stands beside the dark panel, so the script put into a shown design colours it too:
its colour and not its width, which would change the layout, in the preview only, and not when the design styles its own.

## Not in this

A shared link that lasts, or that works while the user's machine is off. That needs hosting; see approach C in
`2026-12-24-preview-server.md`.
