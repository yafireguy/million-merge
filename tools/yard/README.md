# Yard tests and reference solutions

The Yard is the in-browser tutorial under `site/yard/`. This folder holds what
must not be served with it:

- `solutions/NN.js`: a reference solution for each level, written as the player
  would write it in the editor.
- `levels.test.mjs`: for every level, the reference solution passes every check
  and the untouched starter code fails at least one.
- `engine.test.mjs`: the token counter, the context limit, the virtual
  filesystem and shell, the hook plumbing, error line numbers and determinism.
- `level.mjs`: says whether one level is there. `node tools/yard/level.mjs 11`
  fails until level 11 is in the list and has a reference solution.

Run from the repository root:

    node --test tools/yard/

The tests call `runLevel(levelId, code)` from `site/yard/engine/run.js`, the
same function the browser's Web Worker calls, so they exercise the path a
player's code takes. No network, no dependencies.

## A parcel that adds a level

The level tests only test the levels that exist, so they pass before a new
level is written. A parcel that adds one lists two accept commands, in this
order:

    node tools/yard/level.mjs 11
    node --test tools/yard/

The first fails until the level is there. That is what the Gate sees failing
before the work and passing after it. The parcel validator refuses a parcel
that adds a level without it.
