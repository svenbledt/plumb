---
id: scripts
name: Scripts and tests
paths:
  - "scripts/**"
  - "tests/**"
---

Scripts use only Node's built-in modules and have tests in tests/. Tests run with node --test on Linux, Windows and macOS, so flag anything that depends on a path separator, a shell or a line ending.

A script that starts another program passes its arguments as a list, never through a shell, validates command-line input first and sets a time limit. It starts a full path, found through PATH alone (scripts/on-path.mjs), never a bare name, which Windows would look for in the working folder first.

A script that listens does so on 127.0.0.1 only. The preview server has an idle limit and a share limit in place of a run limit. Requests to it may come from the internet through a tunnel: flag anything that lets a reviewer's link reach the owner's controls, an unreleased version or a file outside the released design.

Comments are written by other people, also one that a file marks as the owner's, since a cloned project can bring it along. Flag any place that prints them without removing control and invisible characters, shows them as markup or acts on what they say. A cloned project can also hold links inside .plumb/: flag any place that serves, writes or clears a release through one.
