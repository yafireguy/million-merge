import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkDoc, outline, relativeLinks, countWords } from "./check-doc.mjs";

function repo(files) {
  const root = mkdtempSync(join(tmpdir(), "check-doc-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const SOURCE = "# How to play\n\nRead the [rules](rules.md) first.\n\n## Claim\n\n```bash\ngit commit -s\n```\n\n| A | B |\n|---|---|\n| 1 | 2 |\n";
const GOOD_ES = "# Cómo jugar\n\nLee primero las [reglas](../../rules.md).\n\n## Reclamar\n\n```bash\ngit commit -s\n```\n\n| A | B |\n|---|---|\n| 1 | 2 |\n";

test("outline separates headings, code blocks, tables and prose", () => {
  const doc = outline(SOURCE);
  assert.deepEqual(doc.headings.map((h) => h.level), [1, 2]);
  assert.deepEqual(doc.codeBlocks, ["git commit -s"]);
  assert.equal(doc.tableRows, 3);
  assert.ok(!doc.prose.includes("git commit"));
  assert.ok(outline("# T\n\n```\nnever closed\n").unclosedFence);
});

test("relative links are found; URLs and anchors are skipped", () => {
  assert.deepEqual(relativeLinks("[a](x.md) [b](https://example.com) [c](#top) [d](../y.md#part)"), ["x.md", "../y.md"]);
});

test("words are counted in any script", () => {
  assert.equal(countWords("one two — three"), 3);
  assert.equal(countWords("كيف تلعب"), 2);
});

test("a faithful translation passes", () => {
  const root = repo({ "docs/playing.md": SOURCE, "docs/rules.md": "# Rules\n", "docs/i18n/es/playing.md": GOOD_ES });
  assert.deepEqual(checkDoc("docs/i18n/es/playing.md", { mirrors: "docs/playing.md", root }), []);
});

test("a translation that changes code, structure or links fails", () => {
  const cases = {
    "translated command": GOOD_ES.replace("git commit -s", "git confirmar -s"),
    "dropped section": GOOD_ES.replace("## Reclamar\n", ""),
    "dropped table row": GOOD_ES.replace("| 1 | 2 |\n", ""),
    "broken link": GOOD_ES.replace("../../rules.md", "rules.md"),
    "untranslated copy": SOURCE.replace("rules.md", "../../rules.md"),
    "escaping link": GOOD_ES.replace("../../rules.md", "../../../../etc/passwd"),
  };
  for (const [name, text] of Object.entries(cases)) {
    const root = repo({ "docs/playing.md": SOURCE, "docs/rules.md": "# Rules\n", "docs/i18n/es/playing.md": text });
    assert.ok(checkDoc("docs/i18n/es/playing.md", { mirrors: "docs/playing.md", root }).length > 0, name);
  }
});

test("min-words and sections", () => {
  const root = repo({ "docs/guide.md": "# Guide\n\n## Setup\n\nShort.\n\n## Pitfalls to avoid\n\nAlso short.\n" });
  assert.deepEqual(checkDoc("docs/guide.md", { sections: ["Setup", "Pitfalls"], root }), []);
  assert.equal(checkDoc("docs/guide.md", { sections: ["Verifying"], root }).length, 1);
  assert.equal(checkDoc("docs/guide.md", { minWords: 500, root }).length, 1);
  assert.equal(checkDoc("docs/missing.md", { root }).length, 1);
});

test("the project's own docs pass", () => {
  for (const file of ["README.md", "docs/playing.md", "docs/architecture.md", "docs/adr/README.md", "CONTRIBUTING.md"]) {
    assert.deepEqual(checkDoc(file), [], file);
  }
});
