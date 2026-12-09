# Seeing the design

Read this when you need a picture of a design you built: before the user first sees it, and after every change.

You judge the rendered page, never the source. Take the first way below that works in this session, and say in a
line which one you used.

## Keep a local copy

Whatever the design ends up as, keep its page as a file on disk (for an artifact, the file you publish from). A
browser you start yourself is not signed in to the user's account, so it can open the local file but not a private
artifact link. Render the local file, and publish the same file.

## A design-canvas artifact

An artboard file made for the design canvas (a `.dc.html` page) does not render on its own: it needs the canvas
around it, so a screenshot of the bare file shows nothing. Keep one source for each artboard and generate from it a
standalone preview page (the artboard's markup and styles in an ordinary HTML document) beside the canvas file, and
take your pictures of the preview. Regenerate both from the source on every change, so they cannot drift.

The user can save a version of the artifact from their side between two of yours. Before every publish, read the
live version; if it is not the one you published last, tell the user and ask before you overwrite it.

## Ways to get a picture

1. **A browser tool.** If the session has one (Claude in Chrome, a built-in browser, a Playwright or similar tool),
   open the local file or the artifact link in it, set the window to the width you want, and take a screenshot. This
   is the only way that also lets you hover, focus and click, so prefer it when the design has states worth checking.
2. **The screenshot script.** With Node and Chrome, Edge or Chromium installed:
   `node "${CLAUDE_PLUGIN_ROOT}/scripts/screenshot.mjs" <file or URL> <output folder> [--name <stem>] [<width>x<height> ...]`.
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
