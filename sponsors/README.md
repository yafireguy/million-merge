# The sponsor ledger

This directory is the public record of sponsored blocks. Sponsorship is **not open yet**, so the ledger is empty: it holds the planned prices and no sponsors. The rules are in [docs/sponsoring.md](../docs/sponsoring.md) and [ADR 0024](../docs/adr/0024-sponsored-blocks.md).

Only maintainers change these files. They are listed in `.github/CODEOWNERS`.

## Files

| File | What it holds |
|---|---|
| `prices.yaml` | The planned price of one brick in each ring, and whether sponsorship is open |
| `S-NNNN.yaml` | One sponsorship: who, since when, and which blocks |

## One sponsorship: `S-NNNN.yaml`

The file is named after its `id`. Every key is listed here; any other key is an error.

```yaml
id: S-0001
name: Example Works
url: https://example.org
since: "2026-12-01"
blocks: [1950, 1850]
note: Optional. One line for the ledger. It is not shown on the map.
```

| Key | Rule |
|---|---|
| `id` | `S-` and four digits. The file is named `<id>.yaml` |
| `name` | Plain text, 1 to 60 characters. No `<` or `>`, no line breaks, no control or invisible characters, no leading, trailing or doubled spaces |
| `url` | Starts with `https://`, at most 200 characters, printable ASCII only. It points at a domain name, with no user name, password or port |
| `since` | The date the sponsorship began, written `YYYY-MM-DD` |
| `blocks` | One or more block numbers, each listed once |
| `note` | Optional. Plain text, at most 200 characters, under the same rules as `name` |

A name and a link come from outside the project, so they are treated as untrusted text. The site writes them as text, never as HTML. There are no images in this version.

## How a block is identified

The map is 1,000 by 1,000 cells, cut into 10,000 blocks of 10 by 10 cells. A block's number is its row times 100 plus its column, counted from the top left, both starting at 0. The block that holds cell `x, y` is:

```
floor(y / 10) * 100 + floor(x / 10)
```

`map/allocations.json` uses the same numbers: under `epics`, each epic lists the blocks it has reserved. A block can be sponsored only if an epic has reserved it there, and no block can have two sponsors.

To find a block's number, select a brick on the map, read its cell and use the sum above, or look up the epic in `map/allocations.json`.

## The price list: `prices.yaml`

| Key | Rule |
|---|---|
| `open` | `true` or `false`. While it is `false` the site says sponsorship is not open |
| `currency` | A three-letter code, such as `USD` |
| `per_brick` | A whole number for each ring, 0 to 3. An inner ring is never cheaper than an outer one |
| `or_more` | Optional. Rings where the price is a starting price |
| `terms` | Optional. The sponsor terms: the path of a Markdown file in `docs/`, which must exist. `open: true` and `pay` are refused without it |
| `pay` | Optional. For each ring that can be bought on the site, a live Stripe payment link for one block: `https://buy.stripe.com/` and its code, nothing else. Test links are refused, and two rings cannot share a link |

A block costs 100 times the price of a brick in its ring. The site reads these numbers from the map data; they are not written anywhere else.

The sponsor page shows a "Sponsor a block" button for a ring only when all of these hold: `open` is `true`, `terms` names a file, the ring has a `pay` link, and at least one reserved block in that ring has no sponsor. The price in Stripe is set in Stripe, not here: when a price changes, change both, and check that the page and the checkout agree.

## Checking the ledger

```
node tools/validate-sponsors.mjs
```

CI runs this on every pull request. `node tools/build-map.mjs` runs the same rules and refuses to build the map if the ledger fails, so a name or link that breaks them cannot reach the site.

## Adding a sponsor

Do this only after sponsorship is open and the sponsor has agreed to the published terms.

A payment does not change the map by itself. A maintainer reads the payment in Stripe (the name, the link and the ring the sponsor asked for), agrees the blocks with the sponsor, and records them here.

1. Pick the next free id and create `S-NNNN.yaml` as above.
2. Run `node tools/validate-sponsors.mjs`.
3. Run `node tools/build-map.mjs` and look at the block on the map.
4. Open a pull request. A maintainer reviews it.

To remove a sponsor, delete the file. The repository's history keeps the record.
