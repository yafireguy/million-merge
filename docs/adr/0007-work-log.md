# 0007. Every parcel carries a work log, and its plan is committed first

- Status: Proposed
- Date: 2026-11-28

## Context

The game exists to turn developers into people who can direct an agent well. Until now it checked only the result: the Gate looks at the diff and runs the tests. Nothing asked how the diff came to be. A player could paste a parcel into an agent, push whatever came out, and learn nothing, and a reviewer had no way to tell that work from careful work.

Nobody can watch a player's session. But a good process leaves things behind: a plan that existed before the code, a list of what the agent was given to read, the choices that came up and who made them, the mistakes that were caught. Those can be written down, committed, read by a reviewer, and partly checked by a script.

The habits also have to be practised on real work. Practice in a toy project does not light a brick and is easy to skip.

## Decision

Every parcel pull request includes a **work log**: one Markdown file, `worklog/P-NNNNNN.md`, written by the player. It stays in the repository after the merge, and the map links each brick to it.

The log has six parts.

| Part | What it holds | When |
|---|---|---|
| Plan | What will be done and how, and what was ruled out | Before any code |
| Files | Every file that will be added or changed | Before any code |
| Checks | How the player will know it works | Before any code |
| Context | **Read**: the files handed to the agent. **Kept out**: what was held back, and why. **Sessions**: where one ended and a fresh one began. **Handoff**: the note a fresh session starts from | Read before any code; the rest during the work |
| Decisions | Each choice that came up, as a question with its options, the pick and the reason. "None" must be said | During the work |
| What I caught | What the agent got wrong and how the player noticed | During the work |

The Gate enforces what a script can honestly check:

1. The log exists at the head of the pull request and is shorter than 20,000 characters.
2. **The plan comes first.** The first commit of the pull request changes the work log and nothing else. At that commit Plan, Files, Checks and the reading list are filled in. That commit is the claim.
3. **The plan stays inside the parcel.** Every file the plan names is within the parcel's `touches`.
4. **The work stays inside the plan.** Every changed file is one the plan names. The plan may be changed along the way; the change is then visible in the history.
5. **The reading list is real and fits a budget.** Every entry is a file or folder in the repository. Their sizes, at four bytes to a token, add up to at most 15,000 tokens for a size S parcel and 20,000 for a size M, or the log says why on a line that starts `Over budget:`.
6. **Long work is handed off in writing.** A size M parcel of class builder has a handoff of at least 30 words, committed before the last commit that changes the work.
7. **Decisions are written as decisions.** Each has at least two options, a pick and a reason.
8. **Tests come before the code.** When a parcel's `touches` hold both tests and other files, the first commit after the plan holds tests alone.
9. **Red before green.** The parcel's `accept` commands must fail before the work is done: at the tests commit for a parcel under rule 8, otherwise at the plan commit or the first commit of the work. They must pass at the head, as before.
10. **The log is finished.** At the head, every part is filled in.

Further rules:

- The same rules hold for everyone, maintainers included.
- A parcel may add its own work log and no other file under `worklog/`. The log does not count towards the parcel's size.
- Rules 1 to 8 and 10 are a pure function of the branch's git history. They live in `tools/lib/worklog.mjs` and run in the job that reads the pull request only as data. Rule 9 runs the parcel's commands, so it runs in the tests job, which has no secrets and a read-only token.
- `node tools/workshop.mjs check P-NNNNNN` and `tests P-NNNNNN` run the same code on the player's machine before they push. `context P-NNNNNN` prints a parcel's reading list with sizes.
- The log is read as data. Nothing in it is ever executed.
- A decision that is bigger than the parcel is not made in a work log. The player stops and raises it as a decision issue, and it becomes a decision parcel whose result is an ADR.

## Consequences

- Every brick shows how it was made. A new player can read the logs of merged bricks to see how others plan, what they hand their agent, and what they catch.
- Reviewers have something to ask about. "Why this option?" and "How did you notice that?" have written answers to start from.
- Planning before coding stops being advice. The cheapest moment to find a wrong plan is before the code exists, and the history now shows whether that moment was used.
- A first parcel takes longer. That is the point of it, and it is the main risk to how many people finish one.
- **It can be faked.** A script sees commits, not sessions. A player can write the plan afterwards and reorder the history, or have the agent write the whole log. The rule makes the honest path the easy one and gives reviewers the material to ask questions; it does not prove anything by itself. Nobody should describe it as proof.
- The Gate cannot judge whether a log is true or thoughtful, only that it is there and consistent with the branch. That judgment stays with reviewers.
- Squashing a branch into one commit before review breaks rule 2. Players keep their history until the merge; maintainers squash at merge time, as before.
- `worklog/` grows by one file per merged parcel, like `parcels/`. Both will need splitting into folders long before a million.
- The budget numbers are a first guess, set so that every parcel open today fits with room to spare. They bound what is handed over at the start, not what a session grows to. No script can see a context window.
- A handoff can be written without ever starting a fresh session, and a first commit can be made red on purpose. Both rules ask for an artifact, and the artifact is what a reviewer reads.
- Rule 9 means a parcel whose `accept` commands pass before any work is a defective parcel. Parcel authors must write commands that can fail.

## Alternatives considered

- **Sections in the pull request description.** Easy to add, but the text is not in the repository, cannot be checked by the job that reads the pull request only as git data, has no history, and is lost to anyone reading the code later.
- **Practice drills only.** Drills in a small practice project can plant traps a real parcel cannot, and they stay as optional warm-ups in the Workshop. As the main path they produce nothing for Keep OS and are easy to skip.
- **Ask for the log but do not check it.** A request the Gate does not enforce is skipped by exactly the players who most need it.
- **Record the agent session.** Tools differ, transcripts are huge and can hold secrets, and a transcript shows what happened without showing that the player understood it.
- **Check the plan with a model.** Would judge quality, which the script cannot. It adds a cost and a second thing to trust, and it moves the judgment away from the reviewers the game is training.
