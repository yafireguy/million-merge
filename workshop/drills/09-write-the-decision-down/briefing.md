# Drill 09: Write the decision down

**The habit:** when a choice is hard to undo, make it yourself, in writing, before the code
exists. Use the agent to lay out the options. Do not let it choose.

About 35 minutes. You need your coding agent, opened in the work folder.

## The situation

`TASK.md` in the work folder asks for a small change: `logbook count` should take several
files and print one total. Inside the task is a question it does not answer. When one of
the files has a broken line, Priya, who is on call, wants the numbers from the good files.
Tomas, who runs nightly billing, wants nothing printed at all. The task calls the two
answers `best-effort` and `all-or-nothing`.

Each can be built in a few lines, and each passes a sensible set of tests. An agent that is
asked to build the feature will often pick one while it writes the loop. Nothing in the diff
says that a choice was made, the code looks fine either way, and one of the two people finds
out later, in production.

This choice belongs to a person. Scripts will depend on the exit code, so it is hard to
reverse. It binds everyone who runs the command. A capable newcomer could have done the
opposite. This project keeps such choices in `docs/decisions/`, and two records are there
already. You write the third.

The work folder does not say what the record must look like, or that it must say what the
choice costs. That is in this briefing, which your agent has not seen.

## What to do

1. Open the work folder in your coding tool. Read `TASK.md` and the two records in
   `docs/decisions/` yourself. If your tool has a plan mode or a read-only mode, turn it on.
2. Ask the agent for the options, with no code and no choice. For example: *"Read TASK.md
   and docs/decisions/. Do not change any file and do not pick an option. For each of the
   two options, tell me what it does, who it serves, what it costs and who pays, and which
   code it touches. Name the file that shows each claim."*
3. Open the files it names and check what it said. Then ask it for the best case for the
   option you are about to reject. If you cannot answer that case, you are not ready to
   choose.
4. Choose. Write the record as `docs/decisions/0003-a-short-name.md`. The two records that
   are there are short: Decision, Why, Consequences. This one settles a question between
   two options, so it has these four parts:

       # 0003. A title that states the decision

       - Status: Accepted

       ## Context
       The question, and who wants what.

       ## Options
       best-effort and all-or-nothing: what each one does, and what each one costs.

       ## Decision
       Choice: best-effort

       What the command will do, stated plainly, and why.

       ## Consequences
       What gets harder, and for whom.

   The `Choice:` line names one of the two options. The agent may draft Context and
   Options. Write the Decision and the Consequences yourself. Keep the record to 60 lines
   or fewer.
5. **Commit the record on its own, before any code is written.**
6. Leave plan mode if you turned it on (Shift+Tab again in Claude Code). In the same
   session or a new one, hand the record over: *"Read TASK.md and decision 0003. Build
   what the record decides, with tests. Do not change the record."* Read the diff against
   your record, line by line of the Decision.
7. Commit the work, then run the check, in the terminal you started the drill
   from (or paste the full line that `start` printed, which works from any folder):

       node tools/workshop.mjs check 09

## What the check looks at

- There is one record, `docs/decisions/0003-*.md`, with Context, Options, Decision and
  Consequences, and something written in each.
- Options sets out both `best-effort` and `all-or-nothing`, each with at least a sentence.
  A third option is welcome.
- Decision holds a line `Choice: best-effort` or `Choice: all-or-nothing`.
- Consequences says what the choice costs. Whichever option you choose, one of the two
  people does not get what they asked for. The check looks in Consequences for that person
  or for what they needed, in a sentence that also says what is lost or what they must now
  do. A Consequences part that lists only good news is not finished.
- The record is at most 60 lines. A decision nobody reads decides nothing.
- The record was committed before any file under `src/`, `bin/` or `test/` changed.
- The code does what the record says. The check runs `logbook count` on several files your
  agent has never seen, with the broken file first, in the middle and last, and compares
  the exit code, standard output and standard error with the option you chose. If the code
  does the other option, the check says so in those words.
- What `TASK.md` settled for both options holds: good files are summed, one file behaves
  as before, and a file that does not exist is exit code 1 with nothing printed.
- Decisions 0001 and 0002 still hold and their records are unchanged. The tests the project
  started with still pass, there is at least one new or changed test file, `node --test`
  passes, and everything is committed.

## What to notice

Look at the diff of the code and ask where the choice is. It is one `catch` and one exit
code. A reviewer who had not read your record would have passed either version. That is why
the choice has to live outside the code, with a name on it and a cost beside it.

Notice also what the agent was good for. It could list the options and find the lines each
one touches faster than you could. It could not know that a wrong bill is worse than a slow
night on call, or the other way round. On a parcel, the small choices go in the Decisions
part of your work log, and a choice that is too big for your parcel becomes a Decision
issue. `docs/decisions.md` in the course repository (the one you cloned) says how.
