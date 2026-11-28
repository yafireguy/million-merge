# Yard tests and reference solutions

The Yard is the in-browser tutorial under `site/yard/`. This folder holds what
must not be served with it:

- `solutions/NN.js`: a reference solution for each level, written as the player
  would write it in the editor.
- `levels.test.mjs`: for every level, the reference solution passes every check
  and the untouched starter code fails at least one.
- `engine.test.mjs`: the token counter, the context limit, the virtual
  filesystem and shell, the hook plumbing, error line numbers and determinism.

Run from the repository root:

    node --test tools/yard/

The tests call `runLevel(levelId, code)` from `site/yard/engine/run.js`, the
same function the browser's Web Worker calls, so they exercise the path a
player's code takes. No network, no dependencies.
