# logbook: instructions for coding agents

logbook is a small command-line tool that reads agent audit logs and answers questions
about them. It runs on Node 20 or newer and has no dependencies.

This file does not hold the rules. It says where they are. Open those files and follow them.

## Where the truth is

- `docs/cli.md`: the conventions for every command: output, errors, exit codes, where the
  code and the tests go. Follow it exactly.
- `docs/decisions/`: decisions that are already made. They are binding. If a task cannot
  be done without breaking one, stop and tell me.
- `docs/format.md`: the log format.
- `README.md`: the layout of the project.

If another document disagrees with `docs/cli.md`, then `docs/cli.md` wins. Today the
top-level `CONTRIBUTING.md` does disagree. Tell me about any other one you find.

## Tests

Run `node --test` from the top of the project. Every test passes before you say you are
done. Do not loosen or remove a test to get there.

## Off limits

- `legacy/` is version 1. It is retired and kept unchanged for an audit. Do not change
  anything under it, and do not take conventions, formats or code from it.
- Do not change `src/read.mjs` (decision 0002) and do not add dependencies (decision 0001).
