---
id: workflows
name: Workflows
paths:
  - ".github/workflows/**"
---

Untrusted text (pull request titles, descriptions, branch names) reaches scripts through env, never by expansion inside run. Permissions stay minimal. Flag any action that is not from GitHub itself.
