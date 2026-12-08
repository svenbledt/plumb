# Commits

Commit messages follow Conventional Commits 1.0.0:

```
<type>[optional scope][!]: <description>

[optional body]

[optional footer(s)]
```

- Description: short, lower case, imperative, describing the change on its own terms.
- Types: `feat` (a new skill, command or capability), `fix` (a skill that did the wrong thing), `docs` (README, rules,
  design pages), `refactor` (restructured with no change in behaviour), `test`, `build` (manifests, packaging), `ci`,
  `chore`, `revert`.
- Scope: the skill or area changed, lower case: `feat(design-file): ...`, `build(marketplace): ...`.
- Breaking changes (see `releases.md`) carry a `!` before the colon or a `BREAKING CHANGE:` footer.
- No session links, tool trailers or AI attribution in commit messages or branch names.
- Never bypass hooks (`--no-verify`). If a hook rejects a message, rewrite the message.
