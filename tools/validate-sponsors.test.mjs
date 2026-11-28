import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
  validateSponsor, validatePrices, textProblem, urlProblem, payLinkProblem, isDate, validateRepo, main,
  NAME_MAX, URL_MAX, NOTE_MAX, PRICE_MAX,
} from "./validate-sponsors.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, "validate-sponsors.mjs");

// Every sponsor below is made up for these tests. The real ledger is sponsors/ at the repo root.
const PRICES = `open: false\ncurrency: USD\nper_brick:\n  3: 1\n  2: 5\n  1: 25\n  0: 100\nor_more: [0]\n`;
const good = (extra = {}) => ({ id: "S-0001", name: "Example Works", url: "https://example.org", since: "2026-12-01", blocks: [4950], ...extra });
const goodPrices = (extra = {}) => ({ open: false, currency: "USD", per_brick: { 0: 100, 1: 25, 2: 5, 3: 1 }, or_more: [0], ...extra });
const yamlOf = (o) => Object.entries(o).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join("\n") + "\n";

/** A scratch repo with the demo fixture's ledger (blocks 4950, 4850, 4750 ... are reserved) and an empty sponsors/. */
function scratch({ prices = PRICES } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "sponsors-test-"));
  cpSync(join(HERE, "fixtures", "demo"), dir, { recursive: true });
  mkdirSync(join(dir, "sponsors"));
  if (prices !== null) writeFileSync(join(dir, "sponsors", "prices.yaml"), prices);
  return dir;
}
const put = (dir, name, text) => writeFileSync(join(dir, "sponsors", name), text);
/** Write made-up sponsor terms into a scratch repo, and return the line that names them. */
const TERMS = "docs/sponsor-terms.md";
function withTerms(dir) {
  mkdirSync(join(dir, "docs"), { recursive: true });
  writeFileSync(join(dir, TERMS), "# Sponsor terms\n\nMade up for a test.\n");
  return `terms: ${TERMS}\n`;
}
// Made-up payment links in the shape Stripe gives a live one.
const LINK = { 3: "https://buy.stripe.com/aEU5lN7Rz2XY3Vu000", 2: "https://buy.stripe.com/bFV6mO8Sa3YZ4Wv001" };

test("a well-formed sponsor file has no problems", () => {
  assert.deepEqual(validateSponsor(good(), "S-0001.yaml"), []);
  assert.deepEqual(validateSponsor(good({ note: "Paid for the first attack tests." }), "S-0001.yaml"), []);
  assert.deepEqual(validateSponsor(good({ name: "Müller & Søn 株式会社", url: "https://example.org/about?ref=keep" }), "S-0001.yaml"), []);
});

test("a sponsor file with a wrong shape says what is wrong", () => {
  const errs = (data, name = "S-0001.yaml") => validateSponsor(data, name).join("\n");
  assert.match(errs(null), /not a YAML mapping/);
  assert.match(errs([good()]), /not a YAML mapping/);
  assert.match(errs(good({ logo: "https://example.org/logo.png" })), /unknown key "logo"/);
  for (const key of ["id", "name", "url", "since", "blocks"]) {
    const data = good();
    delete data[key];
    assert.match(errs(data), new RegExp(`missing key "${key}"`));
  }
  assert.match(errs(good({ id: "S-1" })), /id must look like S-0001/);
  assert.match(errs(good({ id: "S-0002" })), /file must be named S-0002\.yaml/);
  assert.match(errs(good({ since: "2026-02-30" })), /since must be a real date/);
  assert.match(errs(good({ since: "next week" })), /since must be a real date/);
  assert.match(errs(good({ since: 20261201 })), /since must be a real date/);
});

test("sponsor names are plain text within a length limit", () => {
  const bad = [
    [42, /must be text/],
    ["", /must not be empty/],
    [" Example", /must not start or end with a space/],
    ["Example  Works", /two spaces in a row/],
    ["Example\nWorks", /control or invisible character/],
    ["Example\u0000", /control or invisible character/],
    ["Example‮skroW", /control or invisible character/], // right-to-left override
    ["Example​Works", /control or invisible character/], // zero-width space
    ["Example Works", /white space other than a plain space/],
    ["<b>Example</b>", /HTML is not allowed/],
    ["<img src=x onerror=alert(1)>", /HTML is not allowed/],
    ["x".repeat(NAME_MAX + 1), new RegExp(`${NAME_MAX + 1} characters long; the limit is ${NAME_MAX}`)],
  ];
  for (const [name, why] of bad) assert.match(textProblem(name, NAME_MAX) ?? "", why, JSON.stringify(name));
  assert.equal(textProblem("x".repeat(NAME_MAX), NAME_MAX), null);
  assert.equal(textProblem("Example & Sons, Ltd.", NAME_MAX), null);
  assert.match(validateSponsor(good({ name: "<script>" }), "S-0001.yaml").join(), /name contains < or >/);
  assert.match(validateSponsor(good({ note: "n".repeat(NOTE_MAX + 1) }), "S-0001.yaml").join(), /note is \d+ characters long/);
});

test("sponsor links are plain https links and nothing else", () => {
  const bad = [
    [null, /must be text/],
    ["http://example.org", /must start with https:\/\//],
    ["javascript:alert(1)", /must start with https:\/\//],
    ["data:text/html,<p>hi", /must start with https:\/\//],
    [" https://example.org", /must start with https:\/\//],
    ["//example.org", /must start with https:\/\//],
    ["HTTPS://example.org", /must start with https:\/\//],
    ["https://example.org/a b", /printable ASCII/],
    ["https://example.org/\u0007", /printable ASCII/],
    ["https://exämple.org", /printable ASCII/],
    ['https://example.org/"onmouseover="x', /not allowed in a link/],
    ["https://example.org/<script>", /not allowed in a link/],
    ["https://user:pass@example.org", /user name or a password/],
    ["https://example.org:8443/", /must not name a port/],
    ["https://localhost/", /must point at a domain name/],
    ["https://192.168.0.1/", /must point at a domain name/],
    ["https://[::1]/", /must point at a domain name/],
    ["https://example.org/a/../b", /plain form; write it as https:\/\/example\.org\/b/],
    ["https://Example.org", /plain form/],
    [`https://example.org/${"a".repeat(URL_MAX)}`, /characters long; the limit is/],
  ];
  for (const [url, why] of bad) assert.match(urlProblem(url) ?? "", why, JSON.stringify(url));
  for (const ok of ["https://example.org", "https://example.org/", "https://www.example.co.uk/keep/sponsors?x=1&y=2#top"]) {
    assert.equal(urlProblem(ok), null, ok);
  }
  assert.match(validateSponsor(good({ url: "http://example.org" }), "S-0001.yaml").join(), /url must start with https/);
});

test("dates are real calendar dates", () => {
  assert.equal(isDate("2026-12-01"), true);
  assert.equal(isDate("2028-02-29"), true);
  for (const bad of ["2026-13-01", "2026-02-29", "2026-1-1", "01-12-2026", "", null, 2026]) assert.equal(isDate(bad), false, String(bad));
});

test("blocks are block numbers, each listed once", () => {
  const errs = (blocks) => validateSponsor(good({ blocks }), "S-0001.yaml").join("\n");
  assert.match(errs([]), /at least one block number/);
  assert.match(errs("4950"), /at least one block number/);
  assert.match(errs([4950, 4950]), /block 4950 is listed twice/);
  assert.match(errs([10000]), /10000 is not a block number/);
  assert.match(errs([-1]), /-1 is not a block number/);
  assert.match(errs([49.5]), /49\.5 is not a block number/);
  assert.match(errs(["4950"]), /"4950" is not a block number/);
  assert.equal(errs([0, 9999]), "");
});

test("the price list must be sane", () => {
  const errs = (data) => validatePrices(data).join("\n");
  assert.equal(errs(goodPrices()), "");
  const noOrMore = goodPrices();
  delete noOrMore.or_more;
  assert.equal(errs(noOrMore), "");
  assert.match(errs(null), /not a YAML mapping/);
  assert.match(errs(goodPrices({ open: "yes" })), /open must be true or false/);
  assert.match(errs(goodPrices({ open: undefined })), /open must be true or false/);
  assert.match(errs(goodPrices({ currency: "dollars" })), /currency must be a three-letter code/);
  assert.match(errs(goodPrices({ discount: 10 })), /unknown key "discount"/);
  assert.match(errs(goodPrices({ per_brick: [1, 5, 25, 100] })), /per_brick must give a price for each ring/);
  assert.match(errs(goodPrices({ per_brick: { 0: 100, 1: 25, 2: 5 } })), /ring 3 has no price/);
  assert.match(errs(goodPrices({ per_brick: { 0: 100, 1: 25, 2: 5, 3: 1, 4: 1 } })), /"4" is not a ring/);
  assert.match(errs(goodPrices({ per_brick: { 0: 100, 1: 25, 2: 5, 3: 0 } })), /ring 3 must be a whole number of at least 1/);
  assert.match(errs(goodPrices({ per_brick: { 0: 100, 1: 25, 2: 5, 3: -1 } })), /ring 3 must be a whole number of at least 1/);
  assert.match(errs(goodPrices({ per_brick: { 0: 100, 1: 25, 2: 5.5, 3: 1 } })), /ring 2 must be a whole number/);
  assert.match(errs(goodPrices({ per_brick: { 0: 100, 1: 25, 2: "5", 3: 1 } })), /ring 2 must be a whole number/);
  assert.match(errs(goodPrices({ per_brick: { 0: PRICE_MAX + 1, 1: 25, 2: 5, 3: 1 } })), /the limit is/);
  assert.match(errs(goodPrices({ per_brick: { 0: 100, 1: 25, 2: 5, 3: 10 } })), /ring 2 costs 5, less than ring 3 at 10/);
  assert.match(errs(goodPrices({ or_more: [4] })), /or_more must be a list of rings/);
  assert.match(errs(goodPrices({ or_more: [0, 0] })), /or_more must be a list of rings/);
  assert.match(errs(goodPrices({ or_more: 0 })), /or_more must be a list of rings/);
});

test("nothing is sold without written terms, and only through a live Stripe payment link", () => {
  const errs = (data) => validatePrices(data).join("\n");
  // Terms: a Markdown file in docs/, and required before opening or listing a link.
  assert.equal(errs(goodPrices({ terms: TERMS })), "");
  assert.equal(errs(goodPrices({ open: true, terms: TERMS })), "");
  assert.match(errs(goodPrices({ open: true })), /open is true but there are no terms/);
  assert.match(errs(goodPrices({ pay: { 3: LINK[3] } })), /pay is set but there are no terms/);
  for (const bad of ["https://example.org/terms", "../terms.md", "docs/Terms.md", "docs/adr/0024-sponsored-blocks.md", "terms.md", 7]) {
    assert.match(errs(goodPrices({ terms: bad })), /terms must be the path of the sponsor terms/, String(bad));
  }

  // Payment links: one per ring, live Stripe links only.
  assert.equal(errs(goodPrices({ terms: TERMS, pay: { 3: LINK[3], 2: LINK[2] } })), "");
  assert.equal(payLinkProblem(LINK[3]), null);
  assert.match(payLinkProblem("https://buy.stripe.com/test_aEU5lN7Rz2XY3Vu000"), /Stripe test link/);
  for (const bad of [
    "http://buy.stripe.com/aEU5lN7Rz2XY3Vu000", "https://buy.stripe.com.example.org/aEU5lN7Rz2XY3Vu000", "https://example.org/pay",
    "https://buy.stripe.com/aEU5lN7Rz2XY3Vu000?prefilled_email=a", "https://buy.stripe.com/aEU5lN7Rz2XY3Vu000/x", "https://buy.stripe.com/",
    "https://user@buy.stripe.com/aEU5lN7Rz2XY3Vu000", "javascript:alert(1)", " https://buy.stripe.com/aEU5lN7Rz2XY3Vu000", 5, null,
  ]) assert.notEqual(payLinkProblem(bad), null, String(bad));
  assert.match(errs(goodPrices({ terms: TERMS, pay: { 3: "https://paypal.me/someone" } })), /pay: the link for ring 3 must be a Stripe payment link/);
  assert.match(errs(goodPrices({ terms: TERMS, pay: { 4: LINK[3] } })), /pay: "4" is not a ring/);
  assert.match(errs(goodPrices({ terms: TERMS, pay: { 3: LINK[3], 2: LINK[3] } })), /rings 2 and 3 share one link/);
  assert.match(errs(goodPrices({ terms: TERMS, pay: {} })), /pay must give a payment link for at least one ring/);
  assert.match(errs(goodPrices({ terms: TERMS, pay: [LINK[3]] })), /pay must give a payment link for at least one ring/);
});

test("the terms the price list names must exist in the repository", () => {
  const dir = scratch({ prices: PRICES + `terms: ${TERMS}\n` });
  assert.deepEqual(validateRepo(dir).errors, [`sponsors/prices.yaml: terms: ${TERMS} does not exist`]);
  withTerms(dir);
  assert.deepEqual(validateRepo(dir).errors, []);
  rmSync(dir, { recursive: true });
});

test("a repo with no sponsors/ directory has nothing to check", () => {
  const dir = scratch();
  rmSync(join(dir, "sponsors"), { recursive: true });
  assert.deepEqual(validateRepo(dir), { errors: [], exists: false, sponsors: 0, blocks: 0, open: false });
  rmSync(dir, { recursive: true });
});

test("an empty ledger with a price list is valid, and a missing price list is not", () => {
  const dir = scratch();
  assert.deepEqual(validateRepo(dir), { errors: [], exists: true, sponsors: 0, blocks: 0, open: false });
  rmSync(join(dir, "sponsors", "prices.yaml"));
  assert.deepEqual(validateRepo(dir).errors, ["sponsors/prices.yaml: the price list is missing"]);
  rmSync(dir, { recursive: true });
});

test("sponsored blocks must be reserved in the position ledger", () => {
  const dir = scratch();
  put(dir, "S-0001.yaml", yamlOf(good({ blocks: [4950, 4850] })));
  assert.deepEqual(validateRepo(dir), { errors: [], exists: true, sponsors: 1, blocks: 2, open: false });
  // Block 0 is a real block of the map, but no epic has reserved it in the fixture.
  put(dir, "S-0002.yaml", yamlOf(good({ id: "S-0002", blocks: [0] })));
  assert.deepEqual(validateRepo(dir).errors, ["sponsors/S-0002.yaml: block 0 is not reserved by any epic in map/allocations.json, so it cannot be sponsored yet"]);
  rmSync(dir, { recursive: true });
});

test("no block is sponsored twice", () => {
  const dir = scratch();
  put(dir, "S-0001.yaml", yamlOf(good({ blocks: [4950, 4850] })));
  put(dir, "S-0002.yaml", yamlOf(good({ id: "S-0002", name: "Another Example", blocks: [4750, 4850] })));
  const r = validateRepo(dir);
  assert.deepEqual(r.errors, ["sponsors/S-0002.yaml: block 4850 is already sponsored in sponsors/S-0001.yaml"]);
  assert.equal(r.sponsors, 1); // the file with a problem is not counted, and would not reach the map
  rmSync(dir, { recursive: true });
});

test("broken and unexpected files are named in the error", () => {
  const dir = scratch();
  put(dir, "S-0001.yaml", "id: S-0001\nname: [unclosed\n");
  put(dir, "S-0002.yaml", yamlOf(good({ id: "S-0002", blocks: [4750] })) + "x".repeat(5000));
  put(dir, "acme.yaml", yamlOf(good()));
  put(dir, "S-0003.yml", yamlOf(good({ id: "S-0003" })));
  put(dir, "notes.txt", "not a ledger file, ignored");
  const errors = validateRepo(dir).errors;
  assert.equal(errors.length, 4);
  assert.match(errors.join("\n"), /sponsors\/S-0001\.yaml: is not valid YAML/);
  assert.match(errors.join("\n"), /sponsors\/S-0002\.yaml: is larger than 4096 bytes/);
  assert.match(errors.join("\n"), /sponsors\/acme\.yaml: a sponsor file is named S-0001\.yaml/);
  assert.match(errors.join("\n"), /sponsors\/S-0003\.yml: a sponsor file is named S-0001\.yaml/);
  rmSync(dir, { recursive: true });
});

test("a broken price list is reported with its file name", () => {
  const dir = scratch({ prices: "open: maybe\ncurrency: USD\nper_brick: {0: 1, 1: 5, 2: 25, 3: 100}\n" });
  const errors = validateRepo(dir).errors.join("\n");
  assert.match(errors, /sponsors\/prices\.yaml: open must be true or false/);
  assert.match(errors, /sponsors\/prices\.yaml: per_brick: ring 0 costs 1, less than ring 1 at 5/);
  rmSync(dir, { recursive: true });
});

test("the command prints what it found and returns an exit code", () => {
  const dir = scratch();
  put(dir, "prices.yaml", PRICES.replace("open: false", "open: true") + withTerms(dir));
  put(dir, "S-0001.yaml", yamlOf(good()));
  let r = spawnSync("node", [CLI, "--root", dir], { encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), "OK: the price list and 1 sponsorship covering 1 block are valid. Sponsorship is open.");

  put(dir, "S-0002.yaml", yamlOf(good({ id: "S-0002", url: "http://example.org", blocks: [4750] })));
  r = spawnSync("node", [CLI, "--root", dir], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^error: sponsors\/S-0002\.yaml: url must start with https:\/\//);
  assert.match(r.stderr, /1 problem\(s\) in the sponsor ledger/);

  r = spawnSync("node", [CLI, "--bogus"], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown option --bogus/);
  rmSync(dir, { recursive: true });
});

test("the main entry point returns exit codes without a child process", () => {
  const dir = scratch();
  const origErr = console.error, origLog = console.log;
  const out = [];
  console.error = console.log = (line) => out.push(line);
  try {
    assert.equal(main(["--root", dir]), 0);
    writeFileSync(join(dir, "map", "allocations.json"), "{ not json");
    assert.equal(main(["--root", dir]), 1);
  } finally {
    console.error = origErr; console.log = origLog;
  }
  assert.match(out.join("\n"), /Sponsorship is not open yet/);
  assert.match(out.join("\n"), /map\/allocations\.json: not valid JSON/);
  rmSync(dir, { recursive: true });
});

test("the repository's own sponsor ledger is valid", () => {
  assert.deepEqual(validateRepo().errors, []);
});
