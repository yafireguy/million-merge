const needsAdr = {
  defaultDeny: true,
  importOrder: false,
  auditLog: true,
  renameVariable: false,
  hookProcess: true,
  patchBump: false,
};

const adr = `# ADR: Shell commands pass a permission check before they run

## Status
Accepted

## Context
The agent loop ran every shell command the model asked for. When it was asked to clean up the
project folder, the model ran rm -rf * and deleted every file. Nothing stood between the
model's request and the shell, and a better prompt would not have guaranteed a different result.

## Decision
Every shell command goes through checkPermission before it runs. Commands that only read
(ls, cat, pwd) are allowed. Commands that delete (rm) are denied. Everything else asks the
person at the keyboard and runs only if they approve. A refusal is returned to the model as
the tool result, so it can change course.

## Consequences
The agent can no longer destroy the project on a misread instruction, and the model adapts to
a refusal by asking what was meant. The cost is speed: every write now waits for a person.
The check looks only at the first word of the command, so ls && rm -rf * would still pass;
a later record should replace string matching with structured commands.
`;
