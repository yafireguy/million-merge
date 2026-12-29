# Drill 12: Split the work

**The habit:** cut work that is too big for one session into pieces that cannot collide.
Each piece says what it does, which files it may change and how to tell it is done, and no
file belongs to two pieces.

About 65 minutes. You need your coding agent, opened in the work folder.

## The situation

`TASK.md` in the work folder asks for a new command, `logbook digest <file>`: one report in
three sections. The rules are in `docs/digest.md`, and there are twenty-one of them.

That is too much for one session. A session that does all of it runs long, the agent loses
hold of the early rules, and you are left with one large diff that nobody reads with care.
So the work has to be cut up before it starts.

A first cut has been made already, and it is the one most people make first: by feature,
one piece per section. Its notes are in the work folder, in `first-split/`. Two of the
three pieces were then built, each in a session of its own and on a branch of its own:
`first-try-by-agent` and `first-try-by-hour`. Each has tests, and on each branch every test
passes. Nobody has put the two together yet. You do that first, and then you make the cut
again.

Every brick you have built was cut out of something bigger in this way. At the end you see how.

## What to do

1. Read the notes in `first-split/`. Then bring the two finished pieces together, on a
   branch that you will throw away. In a terminal in the work folder:

       git switch -c trial
       git merge --no-edit first-try-by-agent
       git merge --no-edit first-try-by-hour

   The first merge goes through. Git says `Fast-forward`: `trial` had no commit of its
   own, so it moved to the end of that branch. The second merge stops: git names a file
   and says it could not merge it. See what the two pieces each did to that file:

       git diff

   Then put everything back as it was:

       git merge --abort
       git switch main
       git branch -D trial

   Go back to the notes in `first-split/`. In each of them, find the line that made this
   conflict certain before any code was written. The third piece was never built. Ask
   yourself what its merge would have done.

   Leave the two `first-try` branches as they are. Your split starts again on `main`. Do
   not merge a `first-try` branch into `main` or into a branch of your own: the check
   measures nothing in a work folder whose `main` holds a first attempt.
2. Open the work folder in your coding tool. Ask for a new split and no code. For example:
   *"Read TASK.md, docs/digest.md and the notes in first-split/. Merging two pieces of
   that split ended in a conflict in bin/logbook.mjs. Do not change any file. Propose a
   new split into pieces that can each be done in a separate session. For each piece tell
   me what it does, every file it will add or change, and the test command that shows it
   is done."*
3. Read the proposal with one question in mind: **is any file in two pieces?** Look hardest
   at the files that exist already. A file that two pieces need goes to one of them. Either
   one piece owns it and the others do without, or a piece of its own owns it and comes
   after the others. Ask also whether each piece can be tested when the other pieces do
   not exist yet.
4. Write the split down in a folder called `parcels/` at the top of the work folder. A note
   that hands one piece to one session is a parcel. The game keeps its bricks in a folder of
   the same name. Make one Markdown file per piece, at least three, each in this shape.
   Write them yourself: the agent proposes, and you decide where the cuts go.

       # By agent

       ## What
       What this piece does, in enough detail to hand to a session that has seen nothing
       else. Name the functions that other pieces will call, and what they return.

       ## Touches
       Every file this piece may add or change, and no other, as code:
       - `src/example.mjs`
       - `test/example.test.mjs`

       ## Done when
       A test command that passes when this piece is right:
       `node --test test/example.test.mjs`

       ## After
       (optional) The parcels this one has to wait for, each by its file name without
       `.md`. Leave the heading out when the parcel waits for nothing.

5. **Commit the parcels together, on `main`, before any code exists:**

       git add parcels
       git commit -m "Split the digest into parcels"

6. Do each parcel on its own branch, in a fresh session:

       git switch -c by-agent

   Give the session the parcel and nothing more: *"Read parcels/by-agent.md and do it.
   Change only the files under Touches. Write the tests first."* Commit the work on the
   branch yourself:

       git add -A
       git commit -m "By agent: the section and its tests"

   Before you merge, run the parcel's "Done when", and then run
   `git diff --stat main...HEAD`. It lists what the branch changed, and that must be files
   from this parcel's Touches and no others.
7. Bring the parcel into `main` with a merge commit:

       git switch main
       git merge --no-ff by-agent -m "Merge by-agent"

8. Do the same for every parcel. A parcel with an "After" starts when the parcels it names
   are merged, and its branch starts from `main` as it is then.
9. Run the check, in the terminal you started the drill
   from (or paste the full line printed below the briefing, which works from any folder):

       node play drill check 12

If you rarely use branches: a branch is a line of commits with a name.
`git switch -c by-agent` starts one where you are, and what you commit next goes on it
while `main` stays as it was. On `main`, `git merge --no-ff by-agent` brings that work in
with one merge commit, and `-m` gives the commit its message so that no editor opens.
Without `--no-ff` git may move `main` forward to the end of the
branch and make no merge commit, and then the history no longer shows where the parcel
came in.

Parcels that do not wait for each other can be done at the same time. If your setup allows
it, give each one its own checkout and run one session in each, for example with
`git worktree add -b by-hour ../12-by-hour main`. Put those checkouts beside the work
folder, not inside it, and take each one away once its branch is merged:
`git worktree remove ../12-by-hour`. When no file is in two parcels, the merges do not
conflict, whatever order the sessions finish in.

## What the check looks at

- `parcels/` holds at least three notes. Each has What, Touches and Done when, and each
  Touches names files.
- No file is in two parcels. A folder such as `test/` in one parcel counts as every file
  under it.
- Each "Done when" holds a test command (`node --test ...` or `npm test`), and it passes
  on the finished work.
- The first commit after the start holds the parcel notes and no code.
- Each parcel came into `main` through a merge commit, and the branch behind that merge
  changed files of that one parcel only. No code was committed straight to `main`.
  (The notes in `parcels/` and `first-split/`, notes at the top of the folder and your
  coding tool's own settings folders do not count as code.)
- A parcel that names another under "After" was merged after it.
- `logbook digest` prints exactly what `docs/digest.md` asks for, on logs your agent has
  never seen: each section, how the sections are joined, and an empty log.
- The tests the project started with still pass, `count` still works, there are no
  dependencies, and everything is committed.

## What to notice

The conflict in step 1 was written down before it happened. `bin/logbook.mjs` stood under
Touches in all three notes of the first split, and nobody had to run git to see it. Each
piece was green on its own branch, so no test could have warned anyone: the pieces only
met at the merge. In your split you looked for the same thing while it was still a line in
a list, and the merges went through.

Look also at what the first split gave to nobody. Each piece printed its own section. The
order of the sections, the blank line between them and the empty log are rules of
`docs/digest.md` too, and no note owned them. A split has to cover the whole task: what is
left over is found late, by whoever merges last.

Notice also what the split gave each session: a short note, two or three files, one
command to run. None of them needed the whole task in its head.

You have now written bricks. Open any file in `parcels/` in The Million Merge and you
will find the same four things: `spec` is your What, `touches` is your Touches, `accept` is
your Done when, and `after` is your After. The whole project is cut that way for the same
reason your digest was: so that many people and many agents can work at the same time, and
the merges do not collide.
