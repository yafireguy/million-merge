# 0026. The game is six moves on a real brick, one more of them yours at each level

- Status: Proposed
- Date: 2026-12-27

## Context

The game has two promises: it trains developers to direct a coding agent, and what they make in training is an operating system. Until now those were two separate things. A newcomer met a tutorial in the browser, then twelve drills on a practice project, then a parcel with its own set of rules, and had to learn the words Yard, Workshop, Gate, ring, class, act, epic and parcel on the way. The training came before the building and looked like something else.

People who were shown the site did not understand the game. Several said so. Nobody outside the project had finished a drill or merged a brick.

The first parcels were also a poor place to start. A newcomer had to understand a kernel before they could judge whether an agent's work on it was right, and judging the agent's work is the thing to be learnt.

## Decision

**One activity.** The training is the building. There is no course to finish first.

**Six moves.** Every brick goes through Brief, Plan, Test, Build, Check, Ship, in that order. Each is a habit from professional work with agents, and each leaves something in git that ADR 0007 already asks for.

**Levels hand the moves over one at a time.** At level 1 the brief, the plan and the cases come with the brick, and the player builds, checks and ships. Level 2 adds the cases, level 3 the plan, level 4 the brief. Level 5 is a job over two sessions with a written handoff. Level 6 is a decision record. A brick's `level` field (1 to 6, optional) says which it is for. Levels are advice: the Gate does not enforce them, and rings (ADR 0004, ADR 0006) are unchanged.

**The first four levels build guards.** A guard is one function that looks at a call and may object, run as a pre-hook. It can veto and can never allow (the hook rule of ADR 0003), so a beginner's mistake leaves Keep OS as it was. The brief is a story anybody understands, the code is about 30 lines, and a player can test it by typing a command.

**Held-back cases.** Each guard has cases in `tests/cases/` that everybody sees, and more in `tests/held/` that are shown in the Check move, after the player has tried three calls of their own. The held-back files are written with each letter moved 13 places, so that nobody, and no agent, reads them by accident.

**One command.** `node play`, or `/play` and `$play` inside Claude Code and Codex, says where the player is and what is next. It works that out from the branch, the commits and the work log and keeps no state of its own, so any agent can take over. It checks each move with the Gate's own code. It never pushes, opens a pull request or answers a reviewer.

**The agent types, the player decides.** Agent instructions may let an agent write the player's words into a file. They tell it not to compose them.

**Three words.** Player-facing text uses brick, move and level. "Parcel" stays in file names, code and earlier records. The browser tutorial becomes "Inside an agent". "The Yard" is only the name of Ring 3.

**Drills belong to levels.** Six levels teach six moves, and some skills do not fit in a small brick: setting limits for an agent, fixing a reported bug, changing old code, standing instructions, splitting a big job. The game offers one drill for each after levels 1 to 5, and never requires one. The other drills take a move from a level and make it harder.

## Consequences

- A newcomer can play the whole process in three minutes on the home page, and be on a real brick after four steps.
- The rules of ADR 0007 hold as they are. A level 4 brick must also have a Brief in its work log, committed with the plan.
- Guards are more pattern matching than security design. They stop known disasters, and somebody who sets out to get past one will. The capability and policy checks in the kernel remain what Keep OS relies on. Documentation must not suggest otherwise.
- The held-back cases are in a public repository and take one line to decode. A player who wants to cheat can. The cases teach; they do not prove anything.
- Levels 1 to 4 need a steady supply of new guards, each with a brief, a worked solution kept out of the repository, and held-back cases. Writing them is work for maintainers and architects.
- Two skill files, one for each agent, have to say the same thing. A test compares them.
- We do not know yet that this is clearer. The measure is whether people who have never seen the game can say what it is after a minute, and whether outside players merge bricks.

## Alternatives considered

- **Explain the old path better.** The text had already been rewritten several times. The trouble was the number of things to understand, not the sentences.
- **Keep the course as the way in.** A course before the work is easy to leave half way, and nothing in it lights a brick.
- **A game in the browser only.** Easy to start, but the player never directs their own agent and Keep OS gains nothing. We keep three minutes of it, as the way in.
- **Let the levels be enforced by the Gate.** Would stop experienced people from starting where they belong, and rings already limit the damage.
- **Hide the held-back cases on a server.** Would need an account and a service that can fail, to protect something that is not a secret.
