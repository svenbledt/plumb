# Seeing the design

Read this when you need a picture of a design you built: before the user first sees it, and after every change.

You judge the rendered page, never the source. Take the first way below that works in this session, and say in a
line which one you used.

## What to point at

Take the picture of the design itself: its file, or `<owner link>raw/<screen>.html` while the preview runs
(`preview.md`). Do not use the owner link alone, which opens the preview's frame with the comment panel around the
design. Write screenshots to a folder outside the design folder, because everything in that one is released to
reviewers.

## Ways to get a picture

1. **A browser tool.** If the session has one (Claude in Chrome, a built-in browser, a Playwright or similar tool),
   open the file or the raw address in it (some refuse local files), set the window to the width you want, and take a
   screenshot. This is the only way that also lets you hover, focus and click, so prefer it when the design has
   states worth checking.
2. **The screenshot script.** With Node and Chrome, Edge or Chromium installed:
   `node "<scripts>/screenshot.mjs" <file or URL> <output folder> [--name <stem>] [<width>x<height> ...]`.
   It writes one PNG per size, named `<stem>-<width>x<height>.png` (`screen` without `--name`; give each page its
   own name, or two pages at one size overwrite each other), and prints their paths; with no sizes it takes 1280x1600 and 390x1600. Read each
   image. A width under 500 is shown in a frame of that width and cut to it, because a headless browser window is
   never narrower; a web address that forbids framing then comes out blank, so check a live site at 500 or more. An
   app that loads its data after the page may still show its loading state in the frame; if it does, take it at 500
   or a little wider directly. It
   exits 2 when it finds no browser; set `PLUMB_BROWSER` to a browser's path to point it at one.
3. **Nothing works.** Say so plainly, give the user the file or link, and ask them to be your eyes. Ask specific
   things you cannot know from the code: does anything overflow or get cut off, what do they notice first, does the
   phone width hold, do the typefaces load. A screenshot from them, attached to the conversation, is as good as your
   own.

## What to look at

Look at the whole page first, at the size it would really be seen, before any detail:

- **First glance.** What are the first three things the eye lands on, and are they the three that matter for the
  screen's purpose?
- **Breakage.** Text overflowing or cut off, elements overlapping, a horizontal scrollbar, an image or font that did
  not load (a fallback face is easy to miss: compare letter shapes with what was chosen), empty gaps.
- **The decisions.** Do the type, colours, density and layout on screen match what was decided? A value can be
  right in the code and wrong in the render.
- **Rhythm.** Is spacing consistent between like things, are edges aligned, are line lengths comfortable to read?
- **The phone width.** Does the order still make sense, are targets large enough to tap, does anything shrink to
  unreadable?
- **States**, when you can reach them: focus is visible, hover and active states exist, the empty and error cases
  are designed.

Write down what you see before deciding what to change. One round of fixes, then render again: a fix often moves a
problem somewhere else.

## Limits to be honest about

A still image shows no motion and no interaction, a headless browser may lack fonts the user's machine has, and a
tall page is cut at the height you asked for (take a taller size, or a second image further down, when it matters).
Say which of these applied when you report what you looked at.
