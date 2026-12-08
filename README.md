# Plumb

A Claude Code plugin that designs the interface before building it.

Ask a coding agent for a dashboard and you get the average dashboard. Plumb makes the design a decision instead of a
default: it talks the screen through with you first, settles on one direction tied to a real reference, writes the
decisions into a design file your project keeps, and checks the built result by looking at it.

**Status: early.** The repository and marketplace are set up; the skills are not written yet.

## Install

```
/plugin marketplace add svenbledt/plumb
/plugin install plumb@plumb
```

## Feedback

If Plumb steered a design somewhere you did not want, that is a fault in Plumb worth reporting:
[open an issue](https://github.com/svenbledt/plumb/issues/new/choose). Bugs and ideas go there too.

## Develop

```
claude plugin validate .      check the manifests
claude --plugin-dir .         run a session with the working copy loaded
```

`CLAUDE.md` and `.claude/rules/` hold the rules for working on the plugin.

## License

MIT, see `LICENSE`.
