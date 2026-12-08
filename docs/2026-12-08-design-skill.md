# The design skill

Status: proposed 2026-12-08, waiting for the owner's approval. Lines marked *(call)* were filled in by the author of
this page, not decided by the owner.

## Intent

A coding agent asked for an interface returns the average one. Plumb makes the design a decision: it works the screen
out with the user, shows it, takes their input, and writes down what was decided.

## Decided by the owner

- It works like a brainstorming skill, for interface and web design.
- It asks interactively and always with a recommendation.
- It builds the design as a Claude Design artifact; the user gives input on it.
- When the user is unhappy with something Plumb guided them to, Plumb recommends opening an issue on its repository.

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
   as token values, and the artifact's link. Later sessions read it first. *(call: name and place)*
7. **Stop.** Plumb ends there. Building the screen in the project's code is ordinary coding that follows `DESIGN.md`
   and the artifact. *(call)*

## When the user is unhappy

Plumb separates two cases. A change of mind ("make it warmer") is input: revise. A result the user dislikes that came
from Plumb's own question, recommendation or step is a fault in Plumb: fix the design first, then say plainly that the
advice was at fault and offer the link to the repository's guidance issue form. Plumb never opens the issue itself and
never sends anything from the user's project; the user writes and submits it. It offers this at most once per fault
and does not nag. *(call: the limits)*

## Without the artifacts server

Plumb says so in one line and builds the same design as a local HTML file in the project, which the user opens in a
browser. Everything else is unchanged. *(call)*

## Approaches

- **One skill with reference files (picked, call).** `skills/design/SKILL.md` holds the flow; the design file's
  format and the unhappy-user handling sit beside it and are read when needed. One entry point, short to load.
- **Several chained skills** (conversation, build, record). Each is smaller, but the hand-offs are where a chain drops
  context, and the flow is one conversation.
- **Slash commands per step.** Predictable, but the user has to know the steps; a skill starts on "design me a page".

A `/plumb` command is added only as a second way in. *(call)*

## Not built

- Implementing the design in the user's codebase.
- A screenshot comparison of built code against the artifact (a later skill, if wanted).
- Style libraries, palettes or font lists: Plumb has no house style.

## Left to the builder

The exact wording of the questions, the order of the decisions for different kinds of screen, and the layout of
`DESIGN.md`.
