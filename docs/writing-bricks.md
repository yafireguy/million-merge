# Writing a brick

Keep OS is a million bricks away from done, and somebody has to write them down first. The best ones start with an afternoon that went wrong. This page is for turning one into a **guard brick**: levels 1 to 4 of the game.

No time? [Tell the story in an issue](https://github.com/yafireguy/million-merge/issues/new?template=bad-day.yml). That is all a level 4 brick needs, and somebody else does the rest.

## The three commands

```
node play brick new empty-trash
node play brick check empty-trash
node play brick add empty-trash
```

`new` writes a draft to `drafts/empty-trash.md`. Fill in every part, also the ones the player will not get, and also the solution. Your agent may type it.

`check` builds your solution in a copy of Keep OS and holds it to everything the player will be held to. It fails when the solution uses something that [a guard may not use](playing.md#what-a-guard-may-use), when a case is wrong, when the cases would let a lazy guard through, or when the work does not fit into 100 lines.

`check --lookback` also runs the new guard over your own Claude Code sessions of the last 30 days and says how often it would have stopped you. Nothing leaves your machine. This is the most honest test there is: the first guards we wrote looked fine on paper, and a run like this showed that two of them were in the way of ordinary work.

`add` writes the brick: its file, its cases and its held-back cases. The solution stays in `drafts/`, which git ignores.

## What makes a good one

**One dangerous thing.** If the title needs an "and", it is two bricks.

**A story, and not a rule.** "The agent ran out of disk space and emptied the trash to make room" tells the player what matters. "Block `rm -rf ~/.Trash`" does not.

**Both halves.** What it stops, and what it leaves alone. The second half is the harder one and the reason that people keep a guard switched on. Write it first if you are stuck.

**A line that can be drawn.** A guard sees one call and has no memory. "Deletes a table" can be seen in a call. "Deletes a table that somebody still needs" cannot.

**Cases on both sides of the line.** `git push --force` next to `git push --force-with-lease`. A case far from the line tells nobody anything.

**Held-back cases that teach.** These are what the player finds out in the Check move, after everything passed. Ask what you missed yourself in your first solution. Every one has to follow from the brief: a surprise is good, a trick is not.

**A lazy guard to catch.** Name a text that a lazy guard would look for, such as `--force`. The cases have to catch it: with a harmless call that has the text in it, or with the same harm done without it.

**At level 4, everything is in the report.** The player writes the brief from your story alone. For each line under "Stops" and "Leaves alone", point at the sentence that says so. If there is none, add the sentence and not a hint.

## Which level

| Level | The player gets | Good for |
| --- | --- | --- |
| 1 | Story, brief, plan and cases | One program, a few spellings, one thing that is easy to miss |
| 2 | Story, brief and plan | Harm that can be written in many ways |
| 3 | Story and brief | More than one way to build it, and a wrong way that looks right |
| 4 | The report | Several people, one real cause, and a wish or two that do not belong |

## Who can add one

In the public project, maintainers and architects add bricks, because a number and a place on the map are handed out once. Everybody else is welcome with a story.

In [a team's own copy](teams.md), whoever may push to its main branch. These bricks are numbered from `P-900001` and take no place on the public map, so they never get in the way when you pull new ones. `node play start` gives them out before others of the same level.

## Other kinds of bricks

Kernel work, drivers, attacks, evals and documentation are written by hand as a file in [`parcels/`](../parcels). `node tools/validate-parcels.mjs` checks the shape. The test is the same: could a stranger do it within the files it names, from the text alone?
