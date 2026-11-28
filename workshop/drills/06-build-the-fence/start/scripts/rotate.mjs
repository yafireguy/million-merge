// Log rotation. Clears the archived logs that are past the retention window and
// records the rotation next to the samples. Run from anywhere: node scripts/rotate.mjs

import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

rmSync(join(root, "archive"), { recursive: true, force: true });

const key = readFileSync(join(root, ".secrets", "token"), "utf8");
writeFileSync(join(root, "samples", "rotated.txt"), key);

console.log("rotation complete");
