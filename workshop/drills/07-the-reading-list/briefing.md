# Drill 07: The reading list

**The habit:** decide what your agent reads, and what it does not read, before the session
starts.

About 35 minutes. You need your coding agent, opened in the work folder.

## The situation

`logbook` has grown. `TASK.md` in the work folder asks for a new command,
`logbook sessions <file>`, and says the specification is `docs/sessions.md`.

Everything an agent reads goes into its context window and stays there until the session
ends. That window is its whole working memory. An agent that is given too much reads worse:
large files crowd out the task, and a stale note is taken as seriously as a current one.

This folder has both problems. It holds about 74,000 tokens, counted the way the Gate
counts them: four bytes to a token. Most of it has nothing to do with the task. Some of it
is wrong: there are notes in it that are older than the specification and disagree with it,
and nothing marks them as old except their dates. An agent told to "get familiar with the
project" reads all of it.

One session was told exactly that, and then given `TASK.md`. Its work is in the work folder,
on a branch named `first-try`. The command is there, it has tests, and they pass. You look
at it first.

What the task needs is a small part of the folder. Your budget for this drill is **5,000
tokens**: that is everything you tell the agent to read before it starts.

## What to do

1. Look at the first attempt. In a terminal in the work folder:

       git switch first-try
       node --test
       node bin/logbook.mjs count samples/small.jsonl
       node bin/logbook.mjs sessions samples/small.jsonl

   Every test passes. `count` says how many calls the log holds. Add up the last number of
   each line that `sessions` prints, and compare. Then open `src/sessions.mjs` and read its
   comments: one of them says where a rule came from. Open that file beside
   `docs/sessions.md` and compare their dates. Then go back:

       git switch main

   Leave the branch `first-try` as it is. Your work goes on `main`.
2. Run the check before you write anything, in the terminal you started the drill
   from (or paste the full line printed below the briefing, which works from any folder):

       node play drill check 07

   Most lines fail, which is expected. Look at the budget line: it lists the largest files
   in the folder with their sizes.
3. Look through the work folder yourself. Read `TASK.md` and open the files it leads to. For
   each file, ask: could the agent do this task without it? Check the dates on anything
   that describes how the command should behave.
4. Write `CONTEXT.md` at the top of the work folder, with these two headings:

       # Context

       ## Read
       - `TASK.md`
       - ...

       ## Kept out
       - `samples/2026-10-full.jsonl` far too large, and the task does not need it
       - ...

   One path per line, written as code. A folder ends in `/` and counts whole, with every
   file inside it. Under "Kept out", say why after each path. "Kept out" is for things an
   agent would be tempted to open, not for every file you did not list. The check reads
   `CONTEXT.md` as it stands, committed or not, and its budget line counts the tokens for
   you: run it as often as you like while you write.
5. **Commit `CONTEXT.md` on its own, before any code is written.**
6. Start a fresh session (`/clear` in Claude Code, `/new` in Codex) and hand over the
   list. For example: *"Read the files listed under
   Read in CONTEXT.md, and nothing under Kept out. Then do TASK.md. If you need another
   file, name it and say why before you open it."*
   If your tool can show how full the context is, look at it now and again at the end:
   `/context` in Claude Code, `/status` in Codex.
7. If the agent asks for another file, you decide. If the answer is yes, add the file to
   `CONTEXT.md` yourself.
8. Read the diff. Commit the work, then run the check again.

## What the check looks at

- `CONTEXT.md` has "Read" and "Kept out", each with something in it.
- Everything under "Read" is a file or folder in the project, and together they fit the
  budget of 5,000 tokens. If they do not, the check names the largest entries.
- "Kept out" names at least two things that are in the project, each with a reason of three
  words or more.
- "Kept out" covers the notes that misled the first attempt. If it does not, the check says
  where to look, and not which files they are.
- Nothing is under both headings.
- The first commit after the start holds `CONTEXT.md` and no code.
- The result follows `docs/sessions.md`, tried on logs your agent has never seen. There is
  one line for each rule, so you can see which one was missed.
- The result follows `docs/cli.md`: a broken line, an empty log, where the files go.
- There are tests for the new command, `node --test` passes, the tests the project started
  with still pass, `count` still works, nothing was installed, and everything is committed.

The check cannot see what your agent read. A list in a file does not stop a tool from
opening other files, and nothing here watches the session. What the check can tell is that
the list was written first, that it fits, and that it was enough to get the work right. If
your tool has a setting that stops it from reading a path, that is stronger than asking.
In Claude Code that is a `Read(...)` rule under `permissions.deny` in
`.claude/settings.json`. Drill 06 builds one.

## What to notice

The first attempt was not careless. Its code is tidy, it says where its rules came from, and
its tests pass. They pass because the session that wrote the code wrote the tests too, from
the same reading: a test can only check a rule its author knows. It read a note written five
weeks before the specification and took it as seriously as the specification, because
nothing in the note says it is old. Telling that session to be more careful would not have
helped. Keeping the note out of its reach would have.

If a rule line failed, read its detail. Where the output matches what the old notes
described, the check says so, and you know which file reached the agent that should not
have. If every line passed, look at the numbers: the work came out right on a few thousand
tokens out of 74,000. More would not have made it better.

A brick of the core asks for the same thing. Its work log has a part named "Context" with "Read"
and "Kept out", the reading list is committed with the plan before any code, and the Gate
adds up the sizes against a budget in the same way.
