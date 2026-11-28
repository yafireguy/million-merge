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

/* ------------------------------------------------------------ decision records */

const ADR = `# 0042. Counts are kept as whole numbers

- Status: Proposed
- Date: 2026-11-28

## Context

Two parcels count lines and disagree about a file that does not end in a newline. One counts
the last line and one does not. Every later parcel that adds counts up needs a single answer.

## Decision

A file's line count is the number of newline characters, plus one when the last character is
not a newline. An empty file counts as zero. The count is a whole number and never an estimate.

## Consequences

The two counting parcels now agree, and their tests can share fixtures. A caller that wanted
an estimate for a very large file has to read it all. We are committed to the rule in the log format.

## Alternatives considered

- **Count newline characters only.** Simpler, but a file with one unterminated line counts as zero, which surprised both reviewers.
- **Let each caller choose.** No argument now, and the same argument in every pull request for ever.
`;
const adrErrors = (text, options = {}, file = "docs/adr/0042-whole-number-counts.md") => checkDoc(file, { adr: true, root: repo({ [file]: text }), ...options });

test("a decision record with the four parts, a status, a date and two weighed alternatives passes", async () => {
  const { ADR_SECTIONS, alternatives } = await import("./check-doc.mjs");
  assert.deepEqual(adrErrors(ADR, { status: "Proposed", minWords: 100, maxWords: 900 }), []);
  assert.deepEqual(ADR_SECTIONS, ["Context", "Decision", "Consequences", "Alternatives considered"]);
  assert.equal(alternatives("- **A.** one\n  two\n- **B.** three\n\nA closing line.").length, 2);
  assert.equal(alternatives("### A\n\nBecause.\n\n### B\n\nBecause.").length, 2);
  assert.deepEqual(adrErrors(ADR.replace("Status: Proposed", "Status: Accepted (target design; see below)"), { status: "Accepted" }), []);
});

test("a decision record says what is missing, in words", () => {
  const one = (text, word, options) => {
    const errors = adrErrors(text, options);
    assert.equal(errors.length, 1, JSON.stringify(errors));
    assert.match(errors[0], word);
  };
  one(ADR.replace("# 0042.", "# 0041."), /title says 0041 but the file is numbered 0042/);
  one(ADR.replace("# 0042. Counts", "# Counts"), /must look like "# NNNN\. Title/);
  one(ADR.replace("- Status: Proposed\n", ""), /missing the line "- Status: Proposed"/);
  one(ADR.replace("Status: Proposed", "Status: Done"), /status "Done" must be Proposed, Accepted/);
  one(ADR.replace("Status: Proposed", "Status: Accepted"), /this record must be "Proposed"/, { status: "Proposed" });
  one(ADR.replace("2026-11-28", "28 November"), /must be a real date written YYYY-MM-DD/);
  one(ADR.replace(/## Consequences[\s\S]*?(?=## Alternatives)/, ""), /missing the section "## Consequences"/);
  one(ADR.replace(/(## Decision\n\n)[\s\S]*?(?=## Consequences)/, "$1Whole numbers.\n\n"), /"Decision" has 2 words; it needs at least 25/);
  one(ADR.replace(/- \*\*Let each caller choose[^\n]*\n/, ""), /lists 1 alternative; a decision has at least two/);
  one(ADR.replace(/(- \*\*Let each caller choose\.\*\*)[^\n]*/, "$1"), /without saying why it was not chosen: "- \*\*Let each caller choose\.\*\*"/);
  one(ADR.replace("Two parcels count lines", "What forces are in play? Two parcels count lines"), /template's own words are still there/);
  one(ADR, /may have at most 50 words of prose/, { maxWords: 50 });

  const swapped = ADR.replace(/(## Decision[\s\S]*?)(## Consequences[\s\S]*?)(?=## Alternatives)/, "$2$1");
  one(swapped, /must come in this order: Context, Decision, Consequences, Alternatives considered/);
  assert.match(adrErrors(ADR, {}, "docs/adr/whole-number-counts.md").join("\n"), /named NNNN-short-title\.md/);
  // Text inside a code block is an example, not a section.
  one(ADR.replace(/## Consequences[\s\S]*?(?=## Alternatives)/, "```markdown\n## Consequences\n\nA long example that is only an example and not this record's own consequences, however many words it has in it.\n```\n\n"), /missing the section "## Consequences"/);
});

test("every decision record in the repository has the shape the check asks for", async () => {
  const { readdirSync } = await import("node:fs");
  const { REPO_ROOT } = await import("./lib/repo.mjs");
  const records = readdirSync(join(REPO_ROOT, "docs", "adr")).filter((n) => /^\d{4}-.*\.md$/.test(n));
  assert.ok(records.length >= 7);
  for (const name of records) assert.deepEqual(checkDoc(`docs/adr/${name}`, { adr: true }), [], name);
});
