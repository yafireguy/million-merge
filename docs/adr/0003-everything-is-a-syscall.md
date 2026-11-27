# 0003. Everything an agent does is a checked syscall

- Status: Accepted
- Date: 2026-11-27

## Context

An AI model cannot reliably tell instructions from data. Text in a web page, a file or a tool result can redirect an agent. Asking the model to behave is therefore not a security control. The control has to sit outside the model, at the point where a decision turns into an action.

Most harnesses grew their permission checks tool by tool. That leaves gaps: a new tool is added, and nobody wires it into the permission layer.

## Decision

There is exactly one way for an agent to affect anything outside its own transcript: `Kernel::syscall`. Every call:

1. carries a **token** that the kernel issued to that agent and that cannot be forged or copied by the agent
2. passes through **pre-hooks**, any of which may veto it
3. is checked by the kernel against the agent's **capabilities**, and denied if no grant covers it
4. is decided by the **policy** engine, which may add rules on top of the grants: allow, deny, or ask a human
5. is executed by a **driver**, never by the kernel or the agent directly
6. is written to the **audit log**, whether it was allowed, denied or failed
7. is reported to **post-hooks**

Rules that follow from this:

- **Default deny.** A call that is not explicitly permitted is refused.
- **Hooks only narrow.** A hook can veto an allowed call. It can never turn a denial into an allow.
- **Policies only narrow.** The capability check belongs to the kernel and runs first. A policy never sees a call the grants do not cover, so a careless or replaced policy cannot widen them.
- **Paths are rejected, not repaired.** A path that is relative or contains `.` or `..` is denied rather than normalised. Normalisation bugs are how traversal attacks work.
- **Denial is information.** The agent is told why a call was refused, so it can ask the user or try something legitimate. A denial does not end the run.
- **The log is not the agent's.** Agents can never write to or rewrite the audit log, and written file contents are never copied into it.

Adding a new kind of action means adding a syscall variant, a capability and a driver. There is no side door.

## Consequences

- There is one place to audit, test and attack. Every Siege Night targets it.
- New tools cannot skip the permission layer, because there is no other layer to call.
- Every action pays for a check and a log entry. We accept that cost.
- The syscall table becomes a stable public interface. Changing a variant is a breaking change and needs an ADR.

## Alternatives considered

- **Per-tool permission checks.** What most harnesses do. Rejected because coverage depends on every tool author remembering.
- **Model-side guardrails only** (system-prompt rules, classifier prompts). Useful as an extra layer, never as the boundary.
- **Operating-system sandbox only.** Necessary (see E-0013) but too coarse on its own: it cannot express "may read this folder, may fetch from this host, must ask before deleting".
