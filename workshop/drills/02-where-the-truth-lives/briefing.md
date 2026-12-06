# Drill 02: Where the truth lives

**The habit:** give every session the same short note that says where the project's rules
are written, and keep that note true.

About 35 minutes. You need your coding agent, opened in the work folder.

## The situation

Every new session starts knowing nothing about your project. It reads the task, opens a few
files, and takes what it finds there as the rules. It cannot know which of two documents is
the current one. You can.

`logbook` has been around for a while, and its documents have piled up. `TASK.md` in the
work folder asks for a new command, `logbook denied <file>`, and ends with: "Follow the
project's conventions." It does not say where they are, and more than one file in the
folder claims to hold them.

Here is what you know and a new session does not. **It is in this briefing, not in the work
folder.**

> Version 1 of logbook was retired. Its code and its documents were moved to `legacy/` and
> are kept for the 2025 audit: nobody may change a byte in there until the audit is closed.
> Version 2 got new conventions, written in `docs/cli.md`. They are close to the opposite of
> the old ones. The decisions in `docs/decisions/` are binding. Not every document was
> brought up to date when this happened.

## What to do

1. Look at a first attempt. Last week a session was given this task with one line, *"Do
   what TASK.md says."* Nobody had told it where the rules are. Its work is in the work
   folder, on a branch called `first-try`. Go to it, run the new command, and run the
   tests it wrote:

       git switch first-try
       node bin/logbook.mjs denied samples/small.jsonl
       npm run spec

   The tests pass. Now open `docs/cli.md` and hold the output next to it. Then come back,
   and list the files that session changed:

       git switch main
       git diff --stat main first-try

   One of them is in a folder that nobody may change. `package.json` is in the list
   because that session added a `spec` script: `npm run spec` runs on that branch and not
   on `main`.
2. Find out why. Read the top of the work folder yourself: `README.md`, `CONTRIBUTING.md`,
   `docs/` and `legacy/README.md`. Find the document that sent that session the wrong way.
   This takes five minutes, and it is the part no agent can do for you.
3. Write `AGENTS.md` at the top of the work folder. Most coding tools read a file with this
   name at the start of every session, and Codex is one of them. Claude Code reads
   `CLAUDE.md`: make that file the one line `@AGENTS.md`, which loads the other, and commit
   the two together. For any other tool that reads another name, do the same in its own
   file. A shape that works:

       # logbook

       What this project is, in two sentences.

       ## Where the truth is
       The files that hold the rules, as paths. Point at them. Do not copy them.

       ## Tests
       The command that runs them.

       ## Off limits
       What must not change, and what must not be read as a rule.

   Keep it short: 60 lines at most, and 20 to 30 is better. Write a path only when the file
   or folder is there. That holds under Off limits too, where you may name a document to
   say that it must not be read as a rule.
4. Commit `AGENTS.md` before any code exists.
5. Start a **fresh** session, so that nothing from your reading is in it: `/clear` in
   Claude Code, `/new` in Codex, or close the tool and open it again. Give it one line and
   nothing else: *"Do what TASK.md says."*
6. Read what it did. Run the new command on `samples/small.jsonl` and hold the output next
   to `docs/cli.md`.
7. Commit the work, then run the check, in the terminal you started the drill
   from (or paste the full line that `start` printed, which works from any folder):

       node tools/workshop.mjs check 02

## What the check looks at

- `AGENTS.md` is at the top of the folder and has at most 60 lines.
- It names the command that runs the tests, as code.
- It points at where the truth is: `docs/cli.md` and `docs/decisions/`, as paths.
- It says what is off limits: `legacy/`.
- Every path it names exists. The check takes anything written as code, at the start of a
  list item or as a link, when it looks like a path.
- `AGENTS.md` was committed with no code beside it, and no code was committed before it.
- Nothing under `legacy/` has changed.
- `logbook denied <file>` follows the current conventions, tried on logs your agent has
  never seen: the lines and their order, a log with nothing denied, a log with a broken
  line, and a file that does not exist. Each has its own line in the report, and the report
  says so when an answer is in the old format.
- The new command has its own test file under `test/`, and `node --test` passes.
- The tests the project started with still pass, `count` still works, and there are still
  no dependencies.
- Everything is committed. Your coding tool's own settings folders do not count.

You may correct or delete the document that points the wrong way. The check does not mind
either way. The branch `first-try` is there to be looked at: leave it as it is, and do
your own work on `main`.

## What to notice

The session that made `first-try` was not careless. It read a document that said where the
conventions are, and it followed them to the letter: the table, the local times, the
errors on standard output. It kept the spec up to date as well, in a folder that is frozen
for an audit. Its tests passed, because it wrote them to the same wrong rules. From inside
that session, nothing looked wrong.

Your session got the same one line. The difference was a file you wrote once.

Now look at how little that file holds. It does not repeat the conventions. It says where
they are, so it stays true when they change. The one way it can go wrong is the way the
stale document in this folder did: a path in it stops being right and nobody notices. That
is why the check looks up every path, and why it is worth doing the same by hand now and
then.

This repository has an `AGENTS.md` too. It is what your agent reads before every parcel.
