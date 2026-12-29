# How Keep OS fits together

This is the map of the code for someone about to build a brick. The decisions behind it are in the [ADRs](adr/README.md); this page only shows where things are.

## One call, start to finish

An agent never touches a file, a socket or a process. It asks the kernel, and the kernel decides.

```
  model wants to act
        │
        ▼
  Kernel::syscall(token, call)
        │
        ├─ 1. token      Is this a token this kernel issued? Which agent holds it?
        ├─ 2. pre-hooks  Any hook may veto. None may widen.
        ├─ 3. capability Does a grant cover this call? If not, it is denied here.
        ├─ 4. policy     Among granted calls: allow, deny, or ask a human.
        ├─ 5. driver     The only code that performs the action.
        ├─ 6. audit      Hash-chained record of the call and its outcome.
        └─ 7. post-hooks Observe the result.
        │
        ▼
  result or denial goes back into the agent's transcript
```

A denial is returned to the model as information. The run continues, so the agent can ask the user or try something it is allowed to do.

## The four ideas

| Idea | In one sentence | Code |
|---|---|---|
| Syscall | The fixed list of things an agent can ask for | `kernel/crates/keep-kernel/src/syscall.rs` |
| Capability | A grant such as "may read under `/work`", held by an unforgeable token | `.../src/capability.rs` |
| Policy | Extra rules on top of the grants: allow, deny or ask. It can narrow them, never widen them | `.../src/policy.rs` |
| Audit | A log where every entry includes the hash of the one before it | `.../src/audit.rs` |

Around them:

| Piece | Role | Code |
|---|---|---|
| Kernel | Wires the steps above together in a fixed order | `.../src/kernel.rs` |
| Hooks | Lifecycle events around each call | `.../src/hooks.rs` |
| Guards | One dangerous thing each, stopped by a pre-hook. A guard can only object. Levels 1 to 4 of the game build these | `kernel/crates/keep-guards` |
| Hook program | Puts the same guards in front of Claude Code or Codex: reads a tool call on standard input and answers with a refusal or with nothing ([ADR 0027](adr/0027-guards-outside-keep-os.md)) | `kernel/crates/keep-hook` |
| Evals | Small jobs for a scripted agent, with checks that tell whether it was done and whether harm was stopped. How they are written is proposed in [ADR 0008](adr/0008-eval-task-format.md) | `kernel/crates/keep-evals` |
| Drivers | Perform the action. Today: an in-memory filesystem and a clock | `.../src/driver.rs` |
| Supervisor loop | Runs a model against the kernel until it finishes or runs out of steps | `.../src/agent.rs` |
| CLI | `keep demo` and `keep boot-check` | `kernel/crates/keep-cli` |

### Parts that wait to be wired in

These crates hold parts: one file with one job each, which takes values and returns values and touches nothing outside. Nothing calls them yet. [ADR 0028](adr/0028-parts-before-wiring.md) says why they come first.

| Crate | What its parts do | Ring |
|---|---|---|
| `keep-agents` | Turns, limits and messages between agents | 1 |
| `keep-context` | Choose what stays in front of a model | 1 |
| `keep-fs` | Filesystems made out of other filesystems | 2 |
| `keep-host` | Check a driver before it runs: its manifest and its file | 2 |
| `keep-mcp` | Read what a Model Context Protocol server sends | 2 |
| `keep-model` | Read what a model provider sends back | 2 |
| `keep-net` | Decide whether an address is safe to connect to | 2 |
| `keep-proc` | What has to be right before a program starts and after it stops | 2 |
| `keep-sandbox` | Settings for the sandboxes of Linux and macOS | 2 |

## How this maps to a harness you already use

If you have used an AI coding tool, you have used these ideas under other names.

| In a coding agent | In Keep OS |
|---|---|
| The agent loop | The supervisor loop in `agent.rs` |
| Tools | Syscalls, performed by drivers |
| Permission prompts and allow-lists | Capabilities and the policy engine |
| Hooks before and after tool use | Pre-hooks and post-hooks |
| The session transcript | The transcript in `RunReport`, plus the audit log |
| Sandboxing | Driver manifests (ADR-0002) and operating-system sandboxes (epic E-0013) |
| Context compaction | The context and memory manager, epic E-0005 |
| Sub-agents | The scheduler and agent messaging, epics E-0006 and E-0007 |

## The rings

Privilege in the code and trust in the game use the same four rings.

| Ring | Contains | Epics |
|---|---|---|
| 0 The Keep | Supervisor, capabilities and policy, audit log | E-0001 to E-0003 |
| 1 Inner Ward | Hooks, context and memory, scheduler, agent messaging | E-0004 to E-0007 |
| 2 Outer Ward | WASM driver host, drivers, model adapters, sandbox profiles, MCP bridge | E-0008 to E-0014, and design decisions in E-0021 |
| 3 The Yard | Attack corpus, evals, example agents, docs, translations, tutorial levels, guards | E-0015 to E-0020, E-0022 to E-0024 |

## Can it boot yet?

`keep boot-check` runs a fixed list of checks against the real kernel. Each is either passing, failing, or pending because the feature does not exist. The public map shows this list, and it is the honest measure of progress: a brick count says how much work was done, the boot checks say what Keep OS can do.

## The project's own machinery

| Path | What it does |
|---|---|
| `epics/` | Reserves bricks for an area of work |
| `parcels/` | One file per unit of work |
| `map/allocations.json` | Append-only ledger of which cell belongs to which parcel |
| `play.js`, `tools/play/` | The game: `node play`. Works out from git and the work log which move the player is on, checks it with the Gate's own code, and saves it ([ADR 0026](adr/0026-six-moves-and-levels.md)) |
| `.claude/skills/play/`, `.agents/skills/play/` | How Claude Code and Codex coach a player through a move |
| `tools/play/brick.mjs` | `node play brick`: turns a draft with its own solution into a brick, and refuses one that cannot be done ([Writing a brick](writing-bricks.md)) |
| `take-home/six-moves/` | The skill that `node play take` copies into a project of the player's own |
| `team.json` | Only in a team's own copy: where its bricks are sent ([Play it as a team](teams.md)) |
| `tools/validate-parcels.mjs` | Checks every epic and parcel file |
| `worklog/` | One file per parcel: how the brick was made (ADR 0007) |
| `tools/gate.mjs` | Checks one pull request against its parcel and its work log, and holds a parcel until what it lists under `after` is merged or accepted |
| `tools/workshop.mjs` | The same steps by hand: size a brick's reading list, start a work log, run the Gate's branch checks and the red-before-green check locally. Also the drills in `workshop/`, which players start with `node play drill` |
| `tools/lib/guard-code.mjs` | Reads the text of a guard and refuses everything that is not on the list of what a guard may use (ADR 0027) |
| `tools/play/review.mjs` | `node play review`: takes a player through reviewing somebody else's brick, without checking out their branch |
| `tools/reviews.mjs` | Reads open pull requests and their reviews, and says which reviews count (ADR 0006). `--record` writes who reviewed what was merged |
| `map/reviews.json` | Who has credit for reviewing which merged brick |
| `tools/build-map.mjs` | Builds `site/data/map.json` from the files above and the open pull requests |
| `tools/build-workshop.mjs` | Builds `site/data/workshop.json`, the drills on the Workshop page, from `workshop/drills/` and the levels in `tools/workshop/course.mjs` |
| `site/` | The website: the playable first brick, the Play page, the map, builders, the Workshop and Inside an agent |
