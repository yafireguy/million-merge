# Sponsored blocks

**Sponsorship is not open yet.** Nothing can be bought today. There is no way to pay and there are no sponsor terms. This page says how sponsored blocks will work, so that the rules are public before the first offer is made. The decision behind them is [ADR 0024](adr/0024-sponsored-blocks.md).

If you would like to sponsor a block when it opens, [register your interest](https://github.com/yafireguy/million-merge/issues/new?template=sponsor.yml). It is a public GitHub issue. It costs nothing and commits you to nothing.

## What a sponsored block is

The map is a grid of 10,000 blocks. A block is a 10 by 10 square of bricks, and each brick is one parcel: a small piece of Keep OS with a spec and tests. An epic reserves blocks for an area of work.

A sponsor pays for a block to be built. The sponsor's name then sits on that block of the map:

- **Dim** while the block still has bricks that are not merged.
- **Lit** once every brick planned for the block is merged. The name links to the sponsor's site.

Only a block that an epic has reserved can be sponsored, because only those blocks have work planned for them. An unsponsored block looks the same as it always did.

## What the work is good for

A sponsor pays for something that is of use to other people before the wall is finished.

- **It trains people.** Every brick is built by somebody who is learning to direct a coding agent: a brief, a plan, tests, a check with cases nobody has seen, and a review. [Teams](teams.md) can use all of it for free, whether they sponsor or not.
- **It is of use early.** A merged guard can be put in front of Claude Code or Codex, where it stops an accident such as a force push. There are finished tools that cover more. What is different here is that every guard has a public plan, tests, a list of what its author missed at first, and a person who can explain it.
- **Anybody can check it.** What Keep OS can do so far is a list of checks that run again on every merge, on [the map page](https://themillionmerge.com/map/).

## If you are a player

Nothing changes in how you play.

- A brick in a sponsored block is an ordinary parcel. You claim it, plan it, build it and get it reviewed the same way. See [how to play](playing.md).
- It passes the same Gate and the same reviews as every other brick. See [reviewing](reviewing.md).
- A sponsor cannot ask for your work to be merged, changed or refused. If anyone tells you otherwise, tell a maintainer.
- Sponsored blocks in Ring 0 are still built by maintainers only. Money does not open the Keep.
- You can see who sponsors a block: select a brick or a cell in it on the map, and the panel says "Sponsored by" with the name.
- Players are not paid from sponsorship in this version.

## If you are a sponsor

### What you get

- The block built by players, in the open, to the same standard as the rest of Keep OS.
- Your name on the wall of the block, as text: dim until the block is complete, then lit and linked.
- A line in the public sponsor ledger, the `sponsors/` directory of the repository.
- The same plain label wherever your name shows: "Sponsored by".

### What you do not get

- A say over what is merged, or when.
- A say over who reviews the work, or a faster or softer review.
- A say over security decisions, parcel specs or the roadmap.
- A logo or any image on the map. Names are text only in this version.
- A promise about a date. A block is finished when players finish it.
- A statement that Keep OS is safe to rely on. Keep OS is security-first. It has not been independently audited, and you should not say it has.

### Prices

The planned price of one brick in each ring is in [sponsors/prices.yaml](../sponsors/prices.yaml), and the [sponsor page](https://themillionmerge.com/sponsor/) shows it as a table. A block costs 100 times the price of a brick in its ring. Bricks nearer the kernel cost more, because they take more skill and more review.

These are planned prices. They may change before sponsorship opens.

### Your name and your link

Your name and link are shown on a public site, so the rules are strict and a program checks them:

- The name is plain text, at most 60 characters. No HTML, no line breaks, no invisible characters.
- The link starts with `https://` and points at a domain name. No other kind of link is accepted.
- The link is marked as sponsored (`rel="sponsored noopener"`), which tells search engines it was paid for.

### How you will pay

Not yet: nothing can be paid for today. When sponsorship opens, it will work like this.

1. On the [sponsor page](https://themillionmerge.com/sponsor/), you choose a ring. The button takes you to a checkout page run by Stripe. The seller is YAFG LLC, and that is the name on your receipt. The Million Merge site never sees your card.
2. At checkout you give the name and the link to show, and say which epic or block you would like.
3. A maintainer writes to the email address from your payment and agrees the blocks with you. If your name or link breaks the rules above, they say so then.
4. The maintainer records the sponsorship in the ledger, in a public pull request. Your name appears on the map when that is merged.

A payment does not change the map by itself. A person records every sponsorship.

## What maintainers may do

- Refuse a sponsor before anything is agreed. They do not owe a public reason.
- Remove a sponsor later. The name comes off the wall and the file leaves the ledger. The repository's history keeps the record.
- Change the planned prices while sponsorship is closed.

Maintainers may not sell anything on the "does not get" list above.

## What is not decided

These questions are open. They need the project owner, and sponsorship will not open until the first two are answered in writing.

- **What happens to a sponsored block whose parcels are never written.** A refund, a move to another block and a time limit are all possible. None has been chosen.
- **The sponsor terms and the refund policy.** They are not written. Until they are, the price list cannot be opened: the validator refuses it.
- Whether a block with fewer than 100 planned bricks costs less.
- How the money is used, and how that is reported.

## For maintainers: the ledger

The format of the ledger is in [sponsors/README.md](../sponsors/README.md). Check it with:

```
node tools/validate-sponsors.mjs
```

CI runs the same check on every pull request. The map builder runs it again and will not publish a ledger that fails.
