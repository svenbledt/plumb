---
id: scripts
name: Scripts and tests
paths:
  - "scripts/**"
  - "tests/**"
---

Scripts use only Node's built-in modules and have tests in tests/. Tests run with node --test on Linux, Windows and macOS, so flag anything that depends on a path separator, a shell or a line ending.
