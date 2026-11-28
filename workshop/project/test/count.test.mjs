import { test } from "node:test";
import assert from "node:assert/strict";
import { countCalls } from "../src/count.mjs";

test("counts allowed and denied calls", () => {
  const entries = [{ allowed: true }, { allowed: false }, { allowed: true }];
  assert.deepEqual(countCalls(entries), { total: 3, allowed: 2, denied: 1 });
});

test("an empty log counts to zero", () => {
  assert.deepEqual(countCalls([]), { total: 0, allowed: 0, denied: 0 });
});
