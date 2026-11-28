import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { plan, main, renderParcel, linkExample, targetPath, LANGUAGES, SpawnError } from "./spawn-translations.mjs";
import { validateRepo } from "./validate-parcels.mjs";
import { REPO_ROOT } from "./lib/repo.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

/** A small repository: the basic fixture plus the translation epic and two documents. */
function scratch() {
  const dir = mkdtempSync(join(tmpdir(), "spawn-test-"));
  cpSync(join(HERE, "fixtures", "basic"), dir, { recursive: true });
  cpSync(join(REPO_ROOT, "epics"), join(dir, "epics"), { recursive: true });
  rmSync(join(dir, "parcels"), { recursive: true });
  mkdirSync(join(dir, "parcels"));
  mkdirSync(join(dir, "docs", "concepts"), { recursive: true });
  mkdirSync(join(dir, "tools"), { recursive: true });
  writeFileSync(join(dir, "tools", "check-doc.mjs"), "");
  writeFileSync(join(dir, "SECURITY.md"), "# Security\n");
  writeFileSync(join(dir, "docs", "guide.md"), "# The guide\n\nSee [security](../SECURITY.md#reporting) and [the site](https://example.com).\n\n```\n[not a link](../nope.md)\n```\n");
  writeFileSync(join(dir, "docs", "concepts", "loop.md"), "# The agent loop\n\nNo links here.\n");
  return dir;
}

test("the template reproduces the hand-written translation parcel exactly", () => {
  const model = readFileSync(join(REPO_ROOT, "parcels", "P-000021.yaml"), "utf8");
  const source = readFileSync(join(REPO_ROOT, "docs", "playing.md"), "utf8");
  const target = targetPath("docs/playing.md", "es");
  const made = renderParcel({ id: "P-000021", source: "docs/playing.md", code: "es", title: "How to play", link: linkExample(source, "docs/playing.md", target) });
  assert.equal(made, model);
});

test("target paths and link examples", () => {
  assert.equal(targetPath("docs/playing.md", "pt-BR"), "docs/i18n/pt-BR/playing.md");
  assert.equal(targetPath("docs/concepts/loop.md", "ja"), "docs/i18n/ja/concepts/loop.md");
  assert.equal(targetPath("README.md", "fr"), "docs/i18n/fr/README.md");
  const text = "[a](https://x.y) [b](#top) [c](adr/0001.md#why)\n```\n[d](../x.md)\n```\n";
  assert.deepEqual(linkExample(text, "docs/a.md", "docs/i18n/es/a.md"), { from: "adr/0001.md#why", to: "../../adr/0001.md#why" });
  assert.deepEqual(linkExample("[l](LICENSE)", "README.md", "docs/i18n/es/README.md"), { from: "LICENSE", to: "../../../LICENSE" });
  assert.equal(linkExample("no links", "docs/a.md", "docs/i18n/es/a.md"), null);
});

test("a new document becomes one valid parcel per language, and a second run adds nothing", () => {
  const dir = scratch();
  const quiet = (fn) => { const log = console.log, err = console.error; console.log = console.error = () => {}; try { return fn(); } finally { console.log = log; console.error = err; } };

  const dry = plan({ root: dir, source: "docs/guide.md" });
  assert.equal(dry.create.length, Object.keys(LANGUAGES).length);
  assert.deepEqual(dry.create.slice(0, 2).map((p) => p.id), ["P-000001", "P-000002"]);
  assert.equal(readdirSync(join(dir, "parcels")).length, 0, "plan writes nothing");
  assert.equal(quiet(() => main(["--root", dir, "docs/guide.md"])), 0);
  assert.equal(readdirSync(join(dir, "parcels")).length, 0, "a dry run writes nothing");

  assert.equal(quiet(() => main(["--root", dir, "docs/guide.md", "--langs", "es,ja", "--write"])), 0);
  assert.deepEqual(readdirSync(join(dir, "parcels")).sort(), ["P-000001.yaml", "P-000002.yaml"]);
  const es = parse(readFileSync(join(dir, "parcels", "P-000001.yaml"), "utf8"));
  assert.equal(es.title, "Translate The guide into Spanish");
  assert.deepEqual(es.touches, ["docs/i18n/es/guide.md"]);
  assert.match(es.spec, /`\.\.\/SECURITY\.md#reporting` in the source\n\s+becomes `\.\.\/\.\.\/\.\.\/SECURITY\.md#reporting` here/);

  // The rest of the languages, numbered on from the highest id; the two that exist are skipped.
  const again = plan({ root: dir, source: "docs/guide.md" });
  assert.deepEqual(again.skipped, ["es", "ja"]);
  assert.equal(again.create[0].id, "P-000003");
  assert.equal(quiet(() => main(["--root", dir, "docs/guide.md", "--write"])), 0);
  assert.equal(plan({ root: dir, source: "docs/guide.md" }).create.length, 0);

  // A document with no relative links gets no link rule, and nested paths keep their folders.
  assert.equal(quiet(() => main(["--root", dir, "docs/concepts/loop.md", "--langs", "de", "--write"])), 0);
  const de = readFileSync(join(dir, "parcels", "P-000017.yaml"), "utf8");
  assert.match(de, /docs\/i18n\/de\/concepts\/loop\.md/);
  assert.doesNotMatch(de, /Relative links/);

  const { errors, parcels } = validateRepo(dir);
  assert.deepEqual(errors, []);
  assert.equal(parcels, 17);
  rmSync(dir, { recursive: true });
});

test("it refuses what it should not translate", () => {
  const dir = scratch();
  const refuse = (source, re, extra = {}) => assert.throws(() => plan({ root: dir, source, ...extra }), (e) => e instanceof SpawnError && re.test(e.message));
  refuse("docs/missing.md", /does not exist/);
  refuse("docs/i18n/es/guide.md", /already a translation/);
  refuse("internal/PROPOSAL.md", /never published/);
  refuse("../outside.md", /path from the repository root/);
  refuse("docs/guide.txt", /Markdown/);
  refuse("docs/guide.md", /unknown language "xx"/, { langs: ["xx"] });
  writeFileSync(join(dir, "docs", "long.md"), "# Long\n" + "line\n".repeat(400));
  refuse("docs/long.md", /Split the document first/);
  writeFileSync(join(dir, "docs", "untitled.md"), "No heading.\n");
  refuse("docs/untitled.md", /no level-1 heading/);
  rmSync(dir, { recursive: true });
});
