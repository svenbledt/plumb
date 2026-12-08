# Commits

Commit messages follow Conventional Commits 1.0.0:

```
<type>[optional scope][!]: <description>

[optional body]

[optional footer(s)]
```

- Description: short, lower case, imperative, no full stop, describing the change on its own terms. The whole first
  line stays within 72 characters.
- Body, when there is one: after one blank line, wrapped at 72 characters, saying why the change was made and what it
  affects. The diff already shows what changed.
- One logical change per commit. A fix and an unrelated tidy-up are two commits; a change and the README line that
  describes it are one.
- Every commit leaves the repository valid: `claude plugin validate .` passes.
- Types: `feat` (a new skill, command or capability), `fix` (a skill that did the wrong thing), `docs` (README, rules,
  design pages), `refactor` (restructured with no change in behaviour), `test`, `build` (manifests, packaging), `ci`,
  `chore`, `revert`.
- Scope: the skill or area changed, lower case: `feat(design-file): ...`, `build(marketplace): ...`.
- Breaking changes (see `releases.md`) carry a `!` before the colon or a `BREAKING CHANGE:` footer.
- Footers: a token with `-` for spaces, then `: ` or ` #`, then the value: `Closes #12`, `Refs: 7d7efc0`.
- Branches: `<type>/<short-topic>` in lower case with hyphens (`feat/design-skill`, `fix/issue-link`). Every change
  reaches `main` through a pull request, the owner's and an agent's included (owner decision, 2026-12-08); nothing is
  pushed to `main` directly. Its title follows the same form as a commit, since a squash merge makes it one.
- History on `main` is never rewritten: no force push, no amended or rebased commits once pushed. A wrong commit is
  followed by a `revert` or a fix.
- Commit and push only when the owner asks, or when a task they gave says to. Merging a pull request is the owner's
  step.
- No session links, tool trailers or AI attribution in commit messages or branch names.
- Never bypass hooks (`--no-verify`). If a hook rejects a message, rewrite the message.
