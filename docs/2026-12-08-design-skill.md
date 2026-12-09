# The design skill

Status: approved by the owner 2026-12-08 and built as `skills/design`. Lines marked *(call)* were filled in by the
author of this page and accepted with the rest.

## Intent

A coding agent asked for an interface returns the average one. Plumb makes the design a decision: it works the screen
out with the user, shows it, takes their input, and writes down what was decided.

## Decided by the owner

- It works like a brainstorming skill, for interface and web design.
- It asks interactively and always with a recommendation.
- It builds the design as a Claude Design artifact; the user gives input on it.
- When the user is unhappy with something Plumb guided them to, Plumb recommends opening an issue on its repository,
  and may open it for them when it can.
- Whether the approved design is then implemented is the user's decision. If they want it, the build goes through
  Superpowers when that plugin is installed, and otherwise through a similar plan, build and check workflow.
- Without the artifacts tools the design is built as a local HTML file.
- The design file is `DESIGN.md` at the project root.

## Flow

1. **Look.** Read what the project already has: a design file, styles, components, the stack. An existing design is
   extended, not replaced.
2. **Purpose.** Open questions, no options: what the screen is for, who uses it, what they should do there.
3. **Decisions.** One at a time through the question dialog, each with two to four concrete choices and the
   recommended one first with its reason: the direction, the reference it is tied to, then type, colour roles, density
   and layout as far as the screen needs them. The user may answer in their own words at any point.
4. **Build.** The design is made as a Claude Design artifact, with realistic content, and the user gets the link. The
   skill asks the artifacts server how to start a design rather than naming a fixed template, since the template is
   per account. *(call)*
5. **Input.** The user reacts in the conversation or by commenting on the artifact; Plumb reads both, revises, and
   says what changed. This repeats until the user approves.
6. **Record.** On approval Plumb writes `DESIGN.md` at the project root: the direction and its reasons, the decisions
   as token values, and the artifact's link. Later sessions read it first.
7. **Offer to build.** Plumb asks whether to implement the design now. On yes, it hands the approved design and
   `DESIGN.md` to Superpowers' planning skill when that is installed; otherwise it plans, builds in small steps and
   compares the built screen with the design by looking.

## When the user is unhappy

Plumb separates two cases. A change of mind ("make it warmer") is input: revise. A result the user dislikes that came
from Plumb's own question, recommendation or step is a fault in Plumb: fix the design first, then say plainly that the
advice was at fault and recommend an issue, once per fault. If the user agrees, Plumb drafts it in general terms with
nothing private, shows the exact text, and after their approval either posts it with the `gh` command from their
account or gives them the text and the form's link. Nothing is posted that the user has not seen. *(call: the limits)*

## Without the artifacts server

Plumb says so in one line and builds the same design as a local HTML file in the project (`design/<screen>.html`),
which the user opens in a browser. Everything else is unchanged.

## Approaches

- **One skill with reference files (picked, call).** `skills/design/SKILL.md` holds the flow; the design file's
  format and the unhappy-user handling sit beside it and are read when needed. One entry point, short to load.
- **Several chained skills** (conversation, build, record). Each is smaller, but the hand-offs are where a chain drops
  context, and the flow is one conversation.
- **Slash commands per step.** Predictable, but the user has to know the steps; a skill starts on "design me a page".

No separate command: the skill is already reachable as `/plumb:design`.

## Changed the same day

On the owner's request, after the first pull request:

- **The skill looks at what it built.** After building, it renders the design at desktop and phone width, judges
  the picture, fixes and renders again (at most three rounds), and only then shows the user. `seeing.md` lists the
  ways to get a picture; `scripts/screenshot.mjs` is the one that needs no browser tool.
- **It keeps asking and listens.** After every version it asks what to change, with an open answer always among the
  choices, does exactly what was asked, looks again, and asks again.
- **The end is the user being happy with the design.** Steps 6 and 7 of the flow above became a short close:
  `DESIGN.md` is written and building is mentioned in one line, not asked as a question.
- **Setup is guided.** `plumb:setup` checks what Plumb uses and installs what is missing with the user.
- **Techniques and stack.** The skill reads the project's stack first (`stack.md`) and offers techniques that fit it
  and the direction (`techniques.md`), always with "none" as a choice; in a new project it guides the choice of a
  stack. Because this knowledge dates quickly, the two files name kinds and platform features only, the skill looks
  specifics up when it recommends them (or, with nothing to look them up with, says the suggestion is from memory), and a monthly issue asks for the files to be reviewed. This sits beside "no
  house style" on purpose: a technique is offered for what the direction needs, not because it exists.

## Around the skill

Added the same day, on the owner's request that the plugin use more than skills:

- **A reviewer agent** (`claude-code/agents/design-critic.md`), given each draft once before the user sees it. It has not sat
  through the conversation, so it is not anchored on the choices made there.
- **A session start hook**: a project with `DESIGN.md` starts every session with a note to read it. This is the
  design memory working when no skill is loaded.
- **A colour drift hook**: after an edit to an interface file, a note names colours the edit added that a
  Plumb-written `DESIGN.md` does not hold, in hex, `rgb()`, `hsl()` or keyword notation (newer notations such as
  `oklch()` are not read). Advisory only.
- **A contrast tool** (`scripts/contrast.mjs`), so ratios are computed.
- **Typefaces** are a required decision: named recommendations that fit, never the first-to-mind faces unless asked
  for, and the user's wish first.
- **`unchosen.md`**: guidance for the small parts of a design. See the first trial below.

## Not built

- An automatic screenshot comparison of built code against the artifact with a measured difference (the comparison is done by looking).
- Style libraries, palettes or font lists: Plumb has no house style.

## Tried

- **2026-12-08, first trial**, headless, before the additions above: "I run a small bakery and need a landing page
  for it. Design it." in an empty folder. With nobody to answer, the skill said so, chose one direction, built a
  local HTML page, looked at desktop and phone screenshots, wrote no `DESIGN.md` (nothing was approved) and ended
  with its questions. The owner looked at the page: its "today" box read as machine-made (a tinted card with an
  accent bar, capital labels over each value, a status dot, a dashed rule). The direction was chosen but the parts
  were not, which is what `unchosen.md` and the reviewer agent answer.
- **2026-12-08, comparison runs**, headless, same request plus "build it as one self-contained HTML file in this
  folder", once without Plumb and twice with it (Superpowers was loaded in all three). Without: cream, brown and rust,
  a serif, a bread illustration, a pill status badge, a strip of three selling points. With, first run (typefaces,
  `unchosen.md`, agent and hooks in place): better content, a bake timetable, but the same palette and headline shape,
  and still a tinted box with an accent bar, capital labels and a status dot; it read `unchosen.md` and did not act
  on it, and never started the reviewer. The skill then gained the predictable-version test and the written
  inventory, and the reviewer step lost its "if". With, second run: it named the cream-and-brown page as the one to
  avoid, built a departures-board page in navy, cobalt and yellow with no boxed card, ran the contrast tool and the
  reviewer, and said it had not seen the page rendered. The pages are in `examples/bakery`.
- **2026-12-08, hooks in a live session**, headless, in a scratch project with a Plumb-written `DESIGN.md`. A fresh
  session quoted the session start note, with the file's direction marked as quoted. After appending a rule with one
  new colour and one known colour written as `rgb()`, the session quoted the drift note, which named only the new
  one.
- **Not yet tried**: an interactive run with the question dialog, building as a Claude Design artifact, reading
  artifact comments, the hand-off to Superpowers, and posting an issue.

## Left to the builder

The exact wording of the questions, the order of the decisions for different kinds of screen, and the layout of
`DESIGN.md`.

**2026-12-09, the look-and-ask loop, unattended** (a one-page site for a pottery teacher, the user unable to answer):
the skill ran `plumb:setup` first, computed contrast, built the page, took screenshots with `scripts/screenshot.mjs`
and read them, edited and looked again three times, rendered the error, booked, waiting-list and empty states, and
ran the reviewer, whose findings moved the class list higher and gave price its own column. It held `DESIGN.md` back
because nobody had said they were happy, which is the close as written. It reported that it could not see the page
narrower than 500 pixels: a headless browser window is never laid out narrower. The screenshot tool now shows a
narrower page in a frame of that width and cuts the picture to it; at a true 390 pixels the same page shows the
places-left dots wrapping onto a second row, which the run could not see. Still untried: the question dialog with a
person answering, a Claude Design artifact, and the close after "this is it".

**2026-12-09, techniques and stack, unattended** (a record shop home page that should "feel alive", in a small React
and Vite project): the skill read `stack.md` and `techniques.md`, then the project's manifest, component and
stylesheet, and left `src/` alone. Its direction was the new-arrivals bin by the till, flipped through one sleeve at
a time, with counts computed from the stock; one idea, built in plain CSS and script with a reduced-motion fallback,
and no parallax or noise added for their own sake. It said it had seen only stills of the flip. Two gaps: its report
did not say what stack it had read, and it did not name the techniques it had left out; the skill text now asks for
both. No library was recommended, so the look-it-up rule was not exercised.

**2026-12-09, the first real session** (the owner, on an existing React and Tailwind product, asking for the look to
be "more professional"; a Claude Design artifact, the question dialog and the close were all used, and two pages
were approved after four rounds). The first two rounds were lost: the skill ran the new-design questions, proposed
a table where the owner liked their cards, and removed a background video and a noise effect as decoration when
those were what the owner liked most. `rework.md` and the changes listed under 0.3.0 in the changelog come from that
session's notes.

**2026-12-09, the rework path, unattended** (a small React and Tailwind dashboard with a looping background video,
a noise-letter title and overloaded server cards, asked for "more professional, there are a lot of sloppy AI
elements"): the skill read `rework.md` first and did not run the new-design questions. It kept the noise title over
the video, the cards with their radius and blurred icon backdrop, the palette and the typeface, and changed the
9 to 11 pixel text, the uppercase monospace labels, the identical icon tile, the three stacked gradients, the stat
boxes and the pulsing dot. It reported what it had assumed the owner wants to keep and left `src/` alone. Looked at
at 1280 pixels: the same product, tidied; a long server name clamps to two lines. Gap: it described the habits
without counts; `rework.md` now asks for the counts in the report too. Not tried: the keep question with a person
answering, and `scripts/tokens.mjs` (it read the small stylesheet directly).

**2026-12-09, the README comparison redone** with version 0.3.0: the bakery request run again unattended (a page
whose headline is the shop's status by the clock, with the day's bake in oven order), set beside the unchanged page
built without the plugin, with the pottery and record shop pages from the trials above as a second row. The picture
is a screenshot of a layout page built for it; the pages themselves are unedited and in `examples/`.

**2026-12-09, more than one agent.** Plumb ships to Claude Code, Codex and Antigravity from this one
folder, with a manifest for each and one shared copy of the skills. Considered and left out: a generated copy of
the skills per agent (three texts to keep in step), and wiring the hooks to every agent at once (Codex
was not installed to run them on, and a hook runs in every session of every user). So the hooks stay Claude
Code only, in `hooks/claude-code.json`; Antigravity gets `rules/design-memory.md` in their place;
Codex gets neither. The skills find the scripts as `../../scripts` from their own folder, and name the question
dialog and the reviewer by what they do.

- **Tried in Antigravity** (`agy` 1.5.24, the working copy installed with `agy plugin install`, headless, the
  bakery request with the user unable to answer): the skill loaded, ran `doctor.mjs`, `contrast.mjs` and
  `screenshot.mjs` from the installed folder, read its screenshots, fixed a wrapped line and a clipped form, and
  held the reviewer back for a first guess as the skill says; it named `ask_question` as the dialog and
  `design-critic` as an agent it could start. The page was looked at at 1280 wide: a bake sheet in blue on paper,
  nothing cut off. In a second folder holding a `DESIGN.md`, a plain request to restyle a button read the file
  first, named the rule as the reason, and used the file's accent colour.
- **Tried in Claude Code** (headless, same request, working copy loaded): the scripts were found without
  `${CLAUDE_PLUGIN_ROOT}`, `plumb:design-critic` ran and its findings were fixed, and the page was looked at at
  1280 wide. A fresh session in the folder with `DESIGN.md` quoted the session start note, so the moved hooks file
  loads. The run also showed that `screenshot.mjs` refuses a `file://` address with a query string; not changed
  here.
- **Not yet tried**: anything in Codex (not installed), whose manifest follows its documentation only, and the
  reviewer and the question dialog actually being used in Antigravity.
- **Gemini CLI** was built first and then dropped by the owner the same day: its documentation says Antigravity
  replaced it on 2026-06-18.
- **2026-12-10, the reviewer in Antigravity.** The review of this change said Antigravity does not know the
  reviewer's tool names. Run there, the `design-critic` agent failed before its first turn: `tool "Read" not found
  in registry`. The file moved to `claude-code/agents/`, where only the Claude manifest loads it as an agent, and
  the skill now gives its text to a read-only subagent elsewhere. Run again in Antigravity on the bakery page and
  its screenshot: the skill read the file, started the built-in `research` type with it, and got located findings
  back (the primary button pulling towards tomorrow, items that differ between the timetable and the bake list,
  unused spacing values); that subagent had no tool that writes or edits files.
