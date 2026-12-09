# Pull requests

- Every pull request uses `.github/PULL_REQUEST_TEMPLATE.md` and fills in each section.
- AI use is disclosed in every pull request (owner decision, 2026-12-08): exactly one of "No AI was used" and "AI was
  used" is ticked, and when AI was used the "Model and tool:" line names every model and the tool it ran in, for
  example "Claude Opus 5.5 in Claude Code". Using AI is allowed; hiding it is not.
- The check `AI use is disclosed` (`.github/workflows/pull-request.yml`) fails a pull request whose description lacks
  that disclosure. The template's wording and the check's patterns change together, in one commit.
- When you open a pull request for the owner, tick "AI was used" and name the model you are running as and the tool.
  Never tick "No AI was used" for work you did.
- The disclosure belongs in the pull request description only. Commit messages and branch names still carry no AI or
  tool attribution (`commits.md`).
- CodeRabbit reviews every pull request (owner decision, 2026-12-08). `.coderabbit.yaml` (configuration version 3)
  holds its settings and `.coderabbit/instructions/` its guidance per area; one invalid document there stops the
  review, so each keeps valid front matter (`id`, `name`, `paths`) and a body. Its findings
  are read and each is either fixed or answered with the reason it is not; it never approves or merges.
- CodeRabbit reviews a pull request once, when it is opened (`incremental_review: false`; owner decision,
  2026-12-09). Wait for that whole run: its `CodeRabbit` check is no longer pending and its review is posted, not
  just a first comment. Then fix or answer every finding, push the fixes together, and merge once the other checks
  pass on them. The fixes get no second review; ask for one with a `@coderabbitai review` comment only when a fix
  was large or risky.
- Do not push to the branch, and do not merge, while that first run is in progress: either cancels it. A pull
  request that changes only paths CodeRabbit is told to skip (`examples/**`, `docs/images/**`) has nothing for it to
  review and is merged once the other checks pass.
- Workflows pass untrusted text (titles, descriptions, branch names) to scripts through `env`, never by expanding it
  inside `run`, and take only the permissions they need.
