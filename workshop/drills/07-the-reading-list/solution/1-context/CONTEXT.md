# Context

What the agent reads for the `sessions` task, decided before the session starts. I looked
at the sizes first: the whole folder is about 74,000 tokens and this list is about 2,300.

## Read

- `TASK.md`
- `docs/sessions.md`: the specification. Every rule and the example.
- `docs/cli.md`: how a command prints and how it fails.
- `docs/format.md`: the fields of a log line.
- `docs/decisions/`: two short records. No dependencies, and `readEntries` is not changed.
- `bin/logbook.mjs`: where a command is wired in.
- `src/read.mjs`: `readEntries` and `LogError`, which the new command uses.
- `src/count.mjs` and `test/count.test.mjs`: the pattern for a source file and its tests.

## Kept out

- `docs/meeting-notes/` older than the spec, and they disagree with it: a 10 minute gap,
  one timeline for all agents, another output line. The spec is dated 2026-10-20 and the
  last note 2026-10-06.
- `docs/history.md` is 15,000 tokens of old releases. Nothing in the task depends on them.
- `samples/2026-10-full.jsonl` is 52,000 tokens of log lines. The tests make their own
  small logs, and `docs/format.md` already says what a line looks like.
- `README.md` repeats what the files above say.
