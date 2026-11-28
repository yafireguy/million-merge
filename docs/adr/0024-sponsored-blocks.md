# 0024. Sponsors pay for blocks to be built and get a name on the wall, nothing more

- Status: Proposed
- Date: 2026-11-28

## Context

The game is free and stays free. The project still has costs: maintainers' time, CI, and one day an independent audit. It needs income that does not change what gets built or how it is checked.

The map gives a natural unit to sell. It is a grid of 10,000 blocks, each 10 by 10 cells, and `map/allocations.json` records which blocks each epic has reserved. A block is 100 bricks of real, tested work.

Two things make this delicate. Keep OS is security-first, so money must never reach a merge decision, a review or a security decision. And a sponsor's name and link are text from outside the project, shown on a public site.

No payment account, legal entity or sponsor terms exist yet. This record sets the rules before the first offer is made.

## Decision

A sponsor pays for one or more blocks to be built. In return the sponsor gets a name on the wall of each block and a line in a public ledger. Nothing else is for sale.

1. **What a sponsor gets.** The sponsor's name, as text, on each sponsored block of the map: dim while the block has unmerged bricks, lit once every brick planned for the block is merged. A link to the sponsor's site. One file in `sponsors/`, the public sponsor ledger.
2. **What a sponsor does not get.** No say over what is merged, who reviews, security decisions, parcel specs or the roadmap. No faster review. No private access.
3. **Same Gate, same reviews.** A brick in a sponsored block is an ordinary parcel. It passes the same Gate and the same reviews (ADR 0004, ADR 0006).
4. **Always labelled.** Wherever a sponsor's name shows, it says "Sponsored by". An unsponsored block shows nothing new.
5. **Maintainers may refuse or remove a sponsor.** They do not owe a reason in public. Removing a sponsor removes the file; git history keeps the record.
6. **Ring 0 can be sponsored but stays maintainer-built.** Money does not open the Keep to anyone.
7. **Text only, and strict.** A name is plain text of at most 60 characters. A link is `https` only. No images, no HTML, no invisible characters. `tools/validate-sponsors.mjs` enforces this in CI, and `tools/build-map.mjs` refuses to publish a ledger that fails. The site writes names as text and marks links `rel="sponsored noopener"`.
8. **Prices are public and per brick.** `sponsors/prices.yaml` holds the planned price of a brick in each ring. A block costs 100 times that. Inner rings cost more.
9. **Closed until a maintainer opens it.** `sponsors/prices.yaml` carries `open: false`. While it does, the site says sponsorship is not open, and the only action is a public issue to register interest.
10. **Paid on Stripe's page, recorded by a person.** The seller is YAFG LLC. Payment is taken through Stripe payment links, one per ring, listed in `sponsors/prices.yaml`. The site holds no payment code and never sees a card. The validator accepts only a live `https://buy.stripe.com/` link, so the site cannot be made to send a sponsor's money anywhere else. A payment changes nothing by itself: a maintainer adds the sponsor file in a pull request.
11. **No terms, no sale.** The price list cannot say `open: true` or list a payment link unless it names the sponsor terms, a file in `docs/` that exists.

**Not decided, and needing the project owner:**

- What happens to a sponsored block whose parcels are never written. A refund, a move to another block, or a time limit are all possible. None is chosen.
- The sponsor terms and the refund policy.
- Whether a block with fewer than 100 planned bricks costs less.
- How the money is used, and whether that is published.

Sponsorship must not open before the first two are settled in writing. Item 11 makes the validator hold that line for the terms.

## Consequences

- The project has a way to earn that scales with the map and funds work that is already planned.
- Review cannot be bought, so a sponsor who wants a block finished sooner can only wait or play.
- A sponsor's name is public for as long as the map is. Maintainers need the right to refuse, and must use it before a file is merged, not after.
- The sponsor ledger is one more protected path. `/sponsors/` is in `CODEOWNERS`, and the parcel validator refuses any parcel that lists it under `touches`.
- A dim name on a block that nobody builds is a visible, standing debt. This is the cost of selling work before it exists, and the reason the open question above must be answered first.
- Taking money brings tax and legal duties this record does not address.

## Alternatives considered

- **Donations with no placement.** Simple and free of any conflict, but a donor gets nothing to point at and the map plays no part. It can run beside this; it does not replace it.
- **Advertising on the site.** Sells players' attention, not built work, and puts third-party scripts on a site for a security-first project. Refused.
- **Paid features for players.** A charge for review or for inner rings would sell the very thing the rings are meant to earn. Extras that leave the game whole may come later under their own record.
- **Letting a sponsor choose or write the work.** A vendor paying for a driver to be built is plausible, but it gives the sponsor a say over the roadmap. It needs its own record and is out of scope here.
- **Sponsoring single bricks.** A million possible names would clutter the map, and one brick is too small to be worth a ledger entry. The block is the unit the map already has.
- **Taking payment on the site itself.** A checkout built into the site would put payment code and third-party scripts on it. A link to Stripe's own page keeps the site static.
- **Lighting a block automatically on payment.** It would need a server holding a secret and write access to the repository. A person recording each sale is slower and far safer while sales are few.
- **Logos on the map.** Images from outside are a larger attack surface and a moderation burden. Text first; images need their own decision.
