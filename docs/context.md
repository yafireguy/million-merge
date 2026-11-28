# Managing your agent's context

An agent knows only what is in its context window: the instructions, the files it has read, every command it ran and everything those commands printed. All of it competes for attention. An agent with a window full of dead ends forgets the rule it read first, repeats a fix it already tried, and edits files outside the plan. This starts long before the window is full.

So context is a budget, and you are the one who spends it. This page is about how.

## The reading list

Every parcel says what to read. Ask for the list, sized:

```bash
node tools/workshop.mjs context P-000011
```

```text
  The parcel
    `parcels/P-000011.yaml`                              353
  Loaded by your tool on its own
    `AGENTS.md`                                          699
  Context: read before planning
    `docs/adr/0003-everything-is-a-syscall.md`           756
    `kernel/crates/keep-kernel/src/syscall.rs`         2,219
  ...
  Total                                               12,785  of 20,000 for a size M parcel
```

The numbers are rough: one token for every four bytes. The budget is 15,000 tokens for a size S parcel and 20,000 for a size M. It is a budget for what you hand over at the start, not for the whole session. Everything else the agent reads, runs and prints comes on top, so a reading list that fits leaves room for the work.

Write the list into your work log under **Context**, in the part named **Read**, before you commit the plan. The Gate checks that every entry is a real file or folder and adds up their sizes. If you need more than the budget, say why on a line that starts `Over budget:`. A reason is accepted. Silence is not.

## Keep things out

What you leave out matters as much as what you put in.

- **Name files. Do not let the agent look around.** "Get familiar with the repository" spends the whole budget before the work starts.
- **Ask for the part, not the file.** One function, one test, one section of a record.
- **Send exploration somewhere else.** If your tool can start a sub-agent, let it read widely in a window of its own and bring back only the answer.
- **Keep output short.** Run the one test you are working on, not the whole suite. Ask for the failures, not the log.
- **Leave out what is generated.** Lock files, build output, the map data.

Write what you kept out, and why, under **Kept out**. A reviewer learns more from that list than from the reading list.

## Know when a session has gone bad

Stop and start again when you see any of these:

- The agent tries a fix it already tried.
- It breaks a rule from `AGENTS.md` that it followed an hour ago.
- It changes a file the plan does not name.
- You have corrected the same thing twice.

Do not argue with a full window. A fresh session with a good note costs minutes. A stale one costs the afternoon.

## Hand off in writing

Before you end a session, write a handoff in the work log under **Context**, in a part named **Handoff**:

```markdown
### Handoff

The delete call exists and the driver removes the file. Decided: deleting a missing file is an
error, not a success. Left to do: the capability check for a path prefix, then the two tests
for a relative path. Run cargo test -p keep-kernel --test fs_delete after every change.
```

It says where things stand, what was decided, what is left, and the command that tells the next session whether it is right. Commit it. Then start a new session and give it the parcel file, the work log and nothing else.

Many tools can shorten a session for you. That summary is written by the agent, for the agent, and you cannot read or correct it. A handoff is one you wrote. Use the tool's summary for a short pause. Use a handoff when the work changes hands, even if both hands are yours.

For a size M parcel of class builder, the Gate asks for a handoff of at least 30 words, committed before the last of the work. Smaller parcels may be done in one sitting. Write where each session ended and the next began under **Sessions**.

## What to find out about your own tool

Tools differ, and they change. Find these five things in yours before your first parcel. The guides in `docs/agents/` are written by players who use each tool.

| Find out | Why |
|---|---|
| How to see how full the window is | So that you reset before it goes bad, not after |
| How to start a clean session | For the handoff |
| How to shorten a session, and what is lost | So that you know when not to |
| How to send work to a sub-agent | For exploration and wide searches |
| Where the instructions file goes, and how to tell it was loaded | `AGENTS.md` is in every reading list |

## What the Gate checks, and what it cannot

| It checks | It cannot check |
|---|---|
| The reading list was written before the code | That the agent read only that |
| Every entry exists, and the total fits the budget | How full the window got |
| A handoff was committed before the last of the work | That you really started a fresh session |
| Kept out and Sessions are filled in | That they are true |

The work log is public, and your reviewer reads it. Write what happened.
