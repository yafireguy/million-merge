# 0028. The inner rings are built as parts first, and wired together when the decisions are made

- Status: Proposed
- Date: 2026-12-28

## Context

Keep OS is what the million bricks are for, and most of it had no bricks. Four areas of the inner rings had none at all: messages between agents, the driver host, process drivers and the MCP bridge. Others had one or two. In the same week there were over 300 open bricks in the outermost ring. Somebody who had finished every level had nowhere to go but back.

The usual answer is that the design has to come first. That is true for half of the work. Whether an agent may message another one, or which part of Keep OS counts tokens, are open questions with a decision parcel each (ADR 0008 to 0023). But a message that is read wrongly is read wrongly under every answer. Splitting a stream into messages, refusing `LD_PRELOAD`, seeing that `2130706433` is `127.0.0.1`: these are needed whatever is decided, and they are where security bugs live.

There is also a practical problem. A brick that extends a shared file waits for every other brick that does. Fifty people cannot work that way.

## Decision

**Parts come first.** A part is one file with one job. It takes values and returns values. It opens no file, starts no program and connects to nothing, and nothing in Keep OS calls it yet. That makes it possible to say whether it is right by looking at it and its tests.

**One crate for each area.** `keep-agents`, `keep-context`, `keep-fs`, `keep-host`, `keep-mcp`, `keep-model`, `keep-net`, `keep-proc` and `keep-sandbox`. A crate's `lib.rs` says what the area is about and holds the few types that several parts share. Maintainers write it.

**A part is found by being there.** The build script `kernel/parts.rs` makes every file in a crate's `src/` a public module. Guards work the same way (ADR 0026). So a brick adds a file and a test file and changes nothing else.

**A part knows nothing by default.** Where a part looks at a call or a capability, a kind it does not know is refused or opens nothing. New kinds will be added to the kernel, and they must not break a part or slip through it.

**Wiring comes later and is work of its own.** When a decision record is accepted, new parcels connect the parts it is about to the kernel. Such a parcel lists the record and the parts under `after`. It is not a part, and the kernel's rules hold for it: one door, default deny, everything in the audit log.

**A part is not a feature.** Nothing we write may count it as one. Can Keep OS do something? The boot checks answer that, and a part does not turn one green.

**Every one of these bricks was solved before it was offered.** The author keeps a solution and tests out of the repository, as for guards. A brick that cannot be done as written is a defect of the brick.

**After the levels, the game leads inward.** Levels teach the process. When a player has finished level 6, `node play start` hands out bricks from the deepest ring that is open to them, and `node play start --core` does so earlier. The rings and what they ask for do not change.

## Consequences

- There is work in the inner rings for many people at once, before the hard questions are answered.
- We build things that may turn out to be shaped a little wrong when they are wired in. They are small. Changing one is a brick.
- Nine crates of parts that nothing uses look like progress and are not yet. The boot checks and this record have to keep saying so.
- A part is only as good as its tests, and its author writes those. Reviewers in the inner rings have to ask what was not tested.
- The supply is limited: each area has a few parts that need no decision. After that, the decision parcels are in the way, and they should be answered first.

## Alternatives considered

- **Decide everything first.** Sixteen decision parcels, written by people who have built nothing in that area yet. The parts teach what the questions are.
- **One crate for all parts.** Less to set up. But the areas will need different dependencies, a WebAssembly runtime in one and none in most, and the kernel should be able to use one without the others.
- **Put them into `keep-kernel`.** Everything in that crate is code that every agent action passes through. It should stay small enough to read in an afternoon.
- **Let the outer ring grow until the design is done.** There is always one more guide to translate. People came to build an operating system.
