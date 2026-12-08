# The project's stack

Last reviewed: 2026-12-08. Read this when you first look at the project, and when the project is new and has no
stack yet.

A design that ignores how the project is built gets rebuilt badly later. What you offer the user (components,
techniques, typeface loading, theming) should be what their stack does well.

## An existing project

Find out, from the files, before asking anything:

- **The framework and its version**: the package manifest and lock file, the framework's config file, the folder
  layout. For a project without JavaScript tooling, the template language and how styles are served.
- **How it is styled**: plain CSS, a preprocessor, CSS modules, a utility framework, a CSS-in-JS library; where
  tokens or theme values live.
- **What components exist**: a component library the project installed, a design system package, or its own
  component folder. Read two or three to learn their conventions.
- **What it already uses for motion, icons and fonts**, and how fonts are loaded.
- **What it must support**: a browser list, a build target, a statement in the readme.

Then design with it:

- Design with the project's components and extend them in their own style. In the draft, which does not run the
  framework, draw each one as plain markup that looks and behaves like it, and name the component it stands for, so
  building it later means using the real one. Propose a new library only when the project has nothing for the job,
  and say what it adds in weight and upkeep.
- Offer techniques (`techniques.md`) in the form that fits: the platform feature where support allows, else the
  library the project already has, else the one that is current and maintained for that framework. Look that one
  up; when you cannot, say it is from memory and may be dated.
- Build the design draft as one standalone page all the same: HTML and CSS, plus plain script where a chosen
  technique or an interaction needs it to be seen working (a canvas texture, a flip, a scroll effect). It is a
  picture to agree on, not the implementation, so it does not use the project's framework or build. But use only
  what the stack can deliver, and write the token names the way the project names things.
- Keep the stack facts that constrain the design for the close, where they go into `DESIGN.md` under Decisions.

Tell the user in two or three lines what you found, so they can correct a wrong reading. This is said even when
the user cannot answer questions and you are choosing for them: the report of what you chose then names the stack
you read and how the design fits it.

## A new project

When there is nothing yet, the stack is part of what the user is deciding, and the wrong one costs them months. Do
not pick silently and do not hand them a comparison table. Guide it like any other decision:

1. Ask what it is and who will keep it running, if you do not know: a content site, an online shop, an app with
   accounts and data, an internal tool; one person or a team; what they or their developers already know. What
   they know outranks what is fashionable.
2. Ask where it must run and what it must connect to, if that is not settled: hosting they already pay for, a
   content system, a back end that exists.
3. Put the choice through the question dialog, or as plain text with the same options when there is no dialog: two or three stacks that really differ (for example a static
   site generator, a full framework with server rendering, a plain HTML and CSS site with no build), each with what
   it is good at, what it costs to keep, and your recommendation with the reason from their answers. "Plain HTML
   and CSS" is a serious option for a small site and should be offered when it fits.
4. Before naming versions, commands or libraries, look them up (a documentation or search tool): the current
   stable version, the current way to start a project, whether the pieces you are combining work together today.
   When the session has nothing to look them up with, you may still recommend from memory: say that it is from
   memory and may be dated, and leave exact versions and commands to be checked when the project is set up.
5. Settle the smaller pieces the same way, with the same lookup rule and the same fallback, only as far as the design needs them now: styling approach, component
   library or none, how fonts are loaded. Leave the rest for when it is built.

If the user has said to skip the questions or cannot answer them, do not ask: choose the stack yourself from what
you know of the project, and say which you chose, what you assumed about the project, and what would change the
choice.

Keep the chosen stack and the reasons for the close, where they go into `DESIGN.md` under Decisions. Setting the project up is building, which
happens only if the user asks for it at the end (`implementing.md`).

## When the user has a preference

It wins. If it will make something in the design hard or impossible, say which thing, once, and design within it.
