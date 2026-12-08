---
id: hooks
name: Hooks
paths:
  - "hooks/**"
---

Hooks run in every session of every user.

- A hook never blocks a tool call and never exits non-zero on input it cannot read.
- It reads only its own input and DESIGN.md, and caps sizes before reading.
- It uses no network, no subprocess and only Node's built-in modules.
- Text taken from a project file is quoted as data in the note it emits, never passed on as an instruction.
- Every change has a test in tests/.
