# 0001. No dependencies

- Status: Accepted

## Decision

logbook uses only what ships with Node. `package.json` has no `dependencies` and no
`devDependencies`, and there is no `node_modules` folder.

## Why

The tool runs on build machines that have no access to the package registry. A dependency
that cannot be installed there breaks every nightly job.

## Consequences

If Node cannot do something, we write the few lines ourselves or we do without.
