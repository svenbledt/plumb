# A comment keeps the moment it was written in

Status: approved by the owner 2026-12-28, built for version 0.9.0. It adds to `2026-12-24-preview-server.md`.

## Intent

On a page that moves, a comment such as "this looks wrong" says nothing without the frame its writer had before them. A
comment pointed at an element, and that was all: not how far the page was scrolled, how large the window was, or where an
animation stood. The user, and the agent, should be able to open exactly what the writer saw.

## Decided by the owner

- Every comment keeps its moment, whether or not it points at something.
- If the design has changed since, the version the writer saw is opened, with a switch to the current one.

## What is kept

An optional field `moment` in each comment. The format of the comment files stays 1: an earlier Plumb ignores the field,
and a comment without it works as before.

| Field | What it holds |
| --- | --- |
| `width`, `height` | the design's window, in CSS pixels |
| `scrollbar` | how wide its scrollbar was; 0 on a phone, and the text wraps differently for it |
| `dark` | whether the writer's system asks for dark pages |
| `x`, `y` | how far the page was scrolled |
| `scrolled` | the parts scrolled by themselves: selector, `x`, `y` |
| `animations` | the CSS and script animations that were running: selector, pseudo-element, name, time |
| `media` | the videos and sounds: selector, time |
| `state` | what the design says of itself, as JSON text of at most 4000 bytes, or null |

It is 8 KB at most. On a page with more animations than fit, those outside the window are dropped first.

It is taken when the place is pressed. A comment that points at nothing takes it when its first letter is typed, since
the page moves on while people write. A line above the button tells the writer so. A design loaded anew drops a moment
that is not sent yet, because it belongs to the version before.

## What the design says of itself

The preview can read scrolling, animations and videos from any page. It cannot look into a canvas or a script's own
variables, so a design that draws its frames itself answers two events on `window`:

- `plumb:save`: put what the frame depends on in `event.detail.state`.
- `plumb:show`: go to `event.detail.state` at once and stay there. It may come more than once. A promise put in
  `event.detail.ready` says when the frame is drawn, for whoever takes a picture of it.

Outside the preview nobody sends them. There is none for playing on: the design is loaded anew for every moment and after
it, because an entrance animation that is over is gone from a page and could not be shown again.

## Opening a moment

The owner's page only. **Show view** under a comment, or a click on its words, gives the design the writer's window, scaled
down to fit, and puts the page where it was. Animations stand at their times, those not listed at their end, and videos
stand still. A line above the design says whose moment it is and which version is shown, with the switch and the way
back.

- A reviewer's comment opens in the release it was written on, from `.plumb/released/<number>/`, of which the last ten are
  kept. When that one is gone, the current design is shown and the line says so.
- The owner's own comments were written on the working copy, of which no copies are kept, so they open in the design as it is.
- When the marked part is out of sight in a changed design, the page scrolls to it.
- While an older release is shown, a new comment of the owner's belongs to that release.
- A design saved meanwhile is loaded again at the same moment, so a fix can be judged at the frame it is about.
- The hosted page has the newest release only, and shows every moment in that one.

Reviewers get no such button: older releases stay the owner's, since one may hold what was taken out for a reason.

For the agent, `preview.mjs look <id> <folder>` writes a picture of the moment at its size, `--now` in the design as it
is. `preview.mjs comments` prints one line about it, of numbers only.

A picture that shows the wrong frame is worse than none, because the comment is judged by it. So the design says when it
stands at the moment (all of it loaded, every place scrolled to, its fonts and videos there, its own `ready` settled, two
frames drawn), the page notes that, and `look` drives the browser itself and waits for it, or fails. What has not come
after five seconds, such as a part that is gone from the design, is not waited for; the picture is taken and `look` says
that not all of the view came back. When the version is no longer kept, `look` refuses and names `--now`, so that today's
design is never taken for the one the writer saw. A screen that only an older release still has can be pictured from it; on
the owner's page it is not listed, as before, and neither are its comments.

The first version of `look` went by the headless browser's own clock, which runs ahead of a design in a process of its
own: 25 of 72 pictures showed the top of the page. After the change none of 72 did.

## Approaches

- **Save the state of the page and put it back (picked).** Small, needs no permission, and gives a page that can be used
  and checked in the current version too.
- **Save a picture.** A page cannot take one of itself. Screen capture asks the reviewer for permission at every comment
  and would send what else is on their screen.
- **Record everything the page does.** Large, slow, and it keeps far more about the reviewer than the comment is about.

## Limits

- A canvas or script animation that does not answer `plumb:save` gets its scroll position back and nothing else.
- What was open (a menu, a dialog) or typed is not kept, unless the design reports it.
- Animated image files, shadow roots and frames inside the design play on.
- The writer's fonts, zoom, browser and wish for less motion are their own; the frame is drawn by the user's browser.

## Tried

On 2026-12-28, on Windows 11 with Node 24 and Edge; the agents ran headless, with prepared messages.

- A flight through a WebGL page, commented on while the camera was still moving: the frame shown again was the same in every
  pixel, on three places of the way, and so was the project chosen on the page.
- **Claude Code**: a reviewer's "This looks broken here, I can't read it" on a page whose fault shows for two seconds only. It
  took the picture, found the fault, quoted the comment and asked. After the yes it compared with `--now`, released, replied
  and resolved. Asked for a canvas in another design, it answered both events without being told to, and in a
  second run, once the skill named it, gave `ready` as well.
- **Antigravity**: the same comment, with the preview started in a terminal of the tester's. It took the picture, found the
  fault, named **Show view** and asked. A preview it started itself did not stay, as before.
- Not tried: a person using **Show view** by hand, a hosted page at Cloudflare with this version (the tests run its code
  without Cloudflare), Codex, macOS and Linux.

## Security

A moment comes from the internet like the comment itself. Every field is checked and copied one by one when it is
stored and again when it is read; `state` is never run and goes to the design alone, as text parsed with `JSON.parse`.
Older releases are served under the owner's link only, in the same sandbox as the design. The agent is shown numbers and
never the text in a moment.
