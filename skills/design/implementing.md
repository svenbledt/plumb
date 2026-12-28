# Implementing an approved design

Read this when the user is happy with a design and has asked for it to be built in the project.

The design conversation is over: the approved design and `DESIGN.md` are the specification. Do not reopen their
decisions while building. If building shows that a decision cannot hold (a layout that breaks with real data, a
colour that fails contrast in a state nobody drew), stop, show the user the case and settle it with them, then update
the design and `DESIGN.md` before going on.

## With Superpowers installed

If Superpowers' `writing-plans` skill is available (`superpowers:writing-plans` in Claude Code), use it: tell the user in one line that the build will go
through Superpowers, then invoke it with the approved design and `DESIGN.md` as the specification. Its plan, its
execution skills and its review steps take over from here. The requirements below still apply; put them in the plan.

## Without it

Follow the same shape yourself:

1. **Plan.** Write a short plan in the conversation: the files to add or change, the order, and how each step will be
   checked. Build on what the project already uses (its framework, its component library, its styling approach); do
   not add a dependency without saying so. List the existing strings on the screen that break a copy rule of the
   design (a case rule, a length rule) and say what happens to each. Get the user's yes.
2. **Tokens first.** Put the token values from `DESIGN.md` into the project's theme or stylesheet under the same
   names, once. Everything after uses the tokens, never a raw value.
3. **Build in small steps.** Structure and content first, then layout, then states and responsive behaviour. Each
   step leaves the project running.
4. **Check after each step** with whatever the project has: its build, its linter, its tests.

## Requirements either way

- **Compare by looking.** When the screen runs, render the built page and compare it with the approved design:
  spacing, type, colour, states, the small-screen layout. Fix what drifted. When the page sits behind a login or
  needs live data, do not skip the comparison. Use whichever of these the project allows, and say which you used: a
  browser tool in a session the user has signed in to, a local test account or test session, or the project's
  build served locally against a small stand-in for its API that returns the design's sample data. If you have no way to see the rendered screen, say so
  and give the user a short list of what to compare; never report that it matches without having looked.
- **Real content.** Build against the project's real data shapes, including the empty, long and failing cases.
- **The functional floor.** Keyboard access, visible focus, text contrast, text scaling and reduced motion are
  checked before the work is called done.
- **Deferred depth and scroll-world assets.** If `DESIGN.md` specifies a 3D scrolling world approved at storyboard
  stage (or a 2.5D/POM asset set not yet generated), follow `scroll-world.md` (or `parallax-webgl.md`) for asset
  generation, `scroll-media.mjs` seam verification and encoding, and integrating `scripts/scroll-world-engine.js`.
  When Superpowers is installed, include that requirement in the plan handed to it.
- **Finish honestly.** Say what was built, what was checked and how, and anything that differs from the approved
  design and why. Add the built screen's location to the Designs section of `DESIGN.md`.
