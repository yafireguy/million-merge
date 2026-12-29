# Play it as a team

For somebody who wants a group of engineers to get good at working with coding agents, and would rather have them build something real than sit through a course.

Everybody on your team directs an agent through small pieces of a real operating system, one move at a time. The pieces come with checks the agent has not seen, so people find out what "all tests pass" is worth, and with a reviewer who asks why. It works with Claude Code and with Codex.

It is free and open source (Apache-2.0). No company has run it with a team yet. If yours is the first, tell us what broke: [open an issue](https://github.com/yafireguy/million-merge/issues/new/choose).

## What people can do afterwards

| After level | They have | On your own code, that is |
| --- | --- | --- |
| 1. Check what the agent built | found what an agent's passing work still gets wrong | reviewing a change an agent wrote |
| 2. Write the cases | written tests before the code, that a wrong version fails | giving an agent a target it cannot talk its way past |
| 3. Make the plan | argued with a plan and ruled something out | catching the wrong approach before it costs a day |
| 4. Write the brief | turned a messy report into something an agent can build from | the ticket you got this morning |
| 5. Keep a long job on track | stopped, written a handoff and finished in a fresh session | anything that takes longer than one sitting |
| 6. Decide in writing | settled a design question with the options that lost | the decision people ask about a year later |

Levels 1 to 4 are one short brick each. Do one of each before you go to 5.

A small brick cannot show everything. After levels 1 to 5 the game offers a drill for a skill that is missing: setting limits an agent cannot argue with, fixing a reported bug, changing old code, standing instructions for every session, and splitting a job that is too big. A drill takes 35 to 65 minutes. `node play drill` lists them, and they are described on [the Workshop page](https://themillionmerge.com/workshop/).

## Two ways to run it

**In the open.** People play like everybody else, under their own GitHub names. Their bricks become part of Keep OS, and their plans and notes are public. There is nothing to set up. Send them to <https://themillionmerge.com/play/>.

**In your own copy.** Nothing leaves your company. Several people can build the same brick, which makes for the best conversations. Make an empty private repository first, then:

```
git clone https://github.com/yafireguy/million-merge.git keep-os-training
cd keep-os-training
git remote rename origin upstream
git remote add origin https://github.com/your-company/keep-os-training.git
node play team setup your-company/keep-os-training
git add team.json
git commit -s -m "This is our team's copy"
git push -u origin main
```

People then clone your copy and type `node play`. The last move sends their brick to you and not to the public project. If your code is not on GitHub, give `team setup` the full address of the copy. People then open the pull request by hand.

On GitHub, the checks run in your copy on every pull request. Put the people who may work in the inner rings in the file `MAINTAINERS`, one GitHub name per line. To get new bricks later: `git pull upstream main`, then `git push`.

## The first session

Ninety minutes, up to about twelve people. Before it starts, everybody has the four steps from <https://themillionmerge.com/play/> behind them. That is where the time goes if they have not.

| Minutes | What |
| --- | --- |
| 0 to 10 | Everybody plays the first brick on the home page, in the browser. It shows the point without a word from you: the tests pass, and it is wrong. |
| 10 to 50 | Everybody takes the same level 1 brick, for example `node play start P-000329`, up to the Check move. Nobody sees the held-back cases before they have tried three calls of their own. |
| 50 to 70 | Compare. Which calls did people try? Whose got past the guard? What did the held-back cases find that nobody thought of? `node play team caught` puts what people wrote on one screen, once they have pushed. |
| 70 to 85 | In pairs: `node play review P-000329` hands you a teammate's guard, once they have pushed it. Try three calls on it, then ask your question out loud, and answer theirs without the agent. Where somebody cannot explain it, that is the part they did not check. |
| 85 to 90 | Everybody names one thing they will do differently on their own work tomorrow. Write them down and ask about them next time. |

These times are a plan and not a measurement. Leave room.

If somebody cannot install the tools, or you have half an hour and a room full of laptops you do not control, there are three bricks that run in the browser: [check what the agent built](https://themillionmerge.com/#first-brick), [write the cases](https://themillionmerge.com/#write-the-cases) and [write the brief](https://themillionmerge.com/#write-the-brief). They take a few minutes each and need no agent.

## Four weeks

| Week | Bricks | Drills, if there is time | Talk about |
| --- | --- | --- | --- |
| 1 | Levels 1 and 2 | `06`, set a limit | What the cases missed, and why they missed it |
| 2 | Level 3 | `10`, a reported bug | What people ruled out in the plan, and whether it was right |
| 3 | Level 4, everybody the same report | `02`, standing instructions | Put the briefs next to each other. They will not say the same thing |
| 4 | None. `node play take ../your-project`, then `/six-moves` on a real ticket | `11`, old code | What was different without the checks |

Week 4 is the one that matters. The command adds one skill file to a project of yours, for Claude Code and Codex. It walks people through the same six moves on their own work.

## Reviewing each other

In your copy, `node play review` hands out the bricks your teammates have pushed, never your own. People read what was asked and what changed, try to get past the guard, ask one question and write a review they can stand behind. It is the part of the job that agents make bigger: more code arrives, and somebody still has to decide whether it is right.

## Bricks from your own bad days

The best exercise is the one your team remembers. In your copy, somebody who was there writes the story down, and the others get it as a brick:

```
node play brick new wrong-cluster
node play brick check wrong-cluster --lookback
node play brick add wrong-cluster
```

`check` builds the writer's own solution and holds it to everything the player will be held to, so nobody gets a brick that cannot be done. With `--lookback` it also says how often the guard would have stopped the writer's own agent in the last 30 days. Bricks made this way are numbered from `P-900001`, stay in your copy, and are given out before the public ones of the same level. How to write a good one: [Writing a brick](writing-bricks.md).

## What a lead can see

In your copy, type `node play team`:

```
  Who  Bricks  Level  Caught  Now on
  ana  2       2      3
  bo   1       1      1       P-000340, Test
```

- `node play team caught` lists what people caught, brick by brick.
- `node play team ana` shows one person's bricks with what they tried, caught and decided.
- `node play team --csv` is for a spreadsheet.
- `node play me` gives everybody their own page, to keep or to show.

All of it is read from the work logs, which everybody on the team can read. Nothing is measured in the background.

**It is not a score, so do not make it one.** The moment "caught" counts toward a review, people write down things they did not catch. Read the logs instead. This is what to look for:

| A log that shows judgement | A log worth asking about |
| --- | --- |
| Names what was ruled out, and why | A plan the agent could have written alone |
| Tried calls that are close to the line | Three calls that nobody would worry about |
| "I thought it would stop this. It did not" | Everything did what was expected, every time |
| Caught something in their own cases | "Nothing", with no word on what they read |

## Questions your security team will ask

**What runs on people's machines?** Git, Node, the Rust compiler, and the coding agent you already allow. The game itself is a few small scripts in `tools/play/` with one dependency, a YAML reader. It asks for no rights and installs nothing outside the folder, except the packages Rust downloads to build. A drill makes a work folder beside it.

**What goes over the network?** `git` talks to your copy. In a team's copy the game asks nobody else anything. There is no account, no tracking and no server of ours. What the coding agent sends to its provider is between you and them, the same as on any other day.

**What becomes public?** In your own copy, nothing. In the open, everything: name, email address in the commits, plans, notes.

**Is Keep OS safe to use?** Do not rely on it. It is security-first by design, it is at the very beginning, and it has not been independently audited. You are here for the practice.

**Do the guards do anything for us?** They can. `node play protect` puts the merged ones in front of Claude Code or Codex in any project, where they stop accidents like a force push or a private key being read. They can only say no. They do not replace a sandbox or your agent's permission rules, and a script can hide what it does from them. If you need something finished today, there are tools made for that, such as [destructive_command_guard](https://github.com/Dicklesworthstone/destructive_command_guard), which cover far more. Ours are here because building one is a good way to learn.

## Give something back

The easiest way is a story. [Tell what an agent did](https://github.com/yafireguy/million-merge/issues/new?template=bad-day.yml), without names or secrets, and it becomes a brick for everybody.

A guard your team built may stop somebody else's bad day. To send one to Keep OS, its author opens the same pull request in the public project, under their own name. The brick has to be open there still. Ask your legal team first if you need to: every commit is signed off with the [Developer Certificate of Origin](https://developercertificate.org).
