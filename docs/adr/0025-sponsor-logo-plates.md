# 0025. A sponsor may put a logo on a plate, a fixed rectangle of blocks

- Status: Proposed
- Date: 2026-11-28

## Context

ADR 0024 lets a sponsor pay for blocks and get a name on the wall, as plain text. It set logos aside: "Images from outside are a larger attack surface and a moderation burden. Text first; images need their own decision." This is that decision.

A text name has two limits. It shows only once a visitor zooms in, and a company that sponsors at scale expects to be shown by its logo, not by its name in a monospace label.

Three things make a logo harder than a name. Keep OS is security-first, and an image is a file from outside the project shown on a public site. Somebody must look at every image before it is shown. And a map covered in logos stops being a map of the work.

## Decision

A sponsor may put a logo on a plate. A plate is a rectangle of whole blocks inside one ring, taken from a fixed public list. Everything else in ADR 0024 holds unchanged.

1. **A fixed list of plates.** `sponsors/plates.yaml` lists every plate: its ring, its rectangle in blocks and its price. Only a maintainer changes it. A plate is not made to order.
2. **One size per ring, larger toward the centre.** The Yard has the smallest plates and the most of them. The Keep has the largest and the fewest. The first list has 16 plates of 4 by 2 blocks in the Yard, 8 of 6 by 3 in the Outer Ward, 4 of 8 by 4 in the Inner Ward, and 2 of 10 by 5 in the Keep.
3. **At most 5% of the map.** All plates together cover at most 50,000 of the map's 1,000,000 bricks. The validator refuses a list that covers more.
4. **A plate has its own price.** It is priced as a whole and the price is public, in `sponsors/plates.yaml`. It is not the per-brick price of ADR 0024. A block inside a listed plate is not sold as a text block.
5. **What the sponsor gets.** The logo on the plate, the label "Sponsored by" with the sponsor's name beside it, a link, and one file in the sponsor ledger. What a sponsor does not get is the list in ADR 0024, item 2, word for word.
6. **Faint until built.** The logo is drawn faint over bricks that are not merged, and at full strength over merged bricks. The plate's outline is lit once every brick in it is merged. Money cannot make unfinished work look finished.
7. **The logo is a file in this repository.** One PNG at `sponsors/logos/S-NNNN.png`, added by a maintainer in the same pull request as the sponsor file. A maintainer makes the PNG from the art the sponsor sends. No address of an image on another site is ever stored or loaded.
8. **PNG only, and checked.** No SVG: it can carry scripts and point at other sites. `tools/validate-sponsors.mjs` checks that the file is a PNG by its content, is not animated, and is within fixed limits of width, height and bytes. `tools/build-map.mjs` refuses to publish a ledger that fails.
9. **Drawn on the map's canvas, from the same origin.** The site's content security policy does not change. The site never writes anything a sponsor supplied as HTML. The name beside the logo is the same checked text as in ADR 0024.
10. **A plate is drawn over ordinary bricks.** The bricks under a plate are ordinary parcels of ordinary epics, and pass the same Gate and the same reviews. A plate adds no work and removes none.
11. **A sold plate is allocated first.** `tools/build-map.mjs --allocate` gives the free blocks inside a sold plate to the next epics of that ring, before other free blocks. This changes where planned work is drawn on the map. It does not change what is planned, in what order it is built, or how it is reviewed.
12. **No logo without written permission.** The sponsor terms must give the project permission to show the logo. The project claims no right in it, and removes it when its owner asks.

**Not decided, and needing the project owner:**

- The price of each plate, and whether one sponsor may hold more than one.
- Whether a plate is held for good or for a term.
- What happens to a plate whose bricks are never written. This is the first open question of ADR 0024, and a plate makes it larger.
- Whether sponsor logos are also shown beside the map. With the whole map on screen a plate in the Keep is under 100 pixels wide and a plate in the Yard about 30, so a visitor must zoom in to read one.

Plates must not go on sale before the first three are settled in writing.

## Consequences

- For plates only, this record replaces the words "No images" in ADR 0024, item 7. A sponsor of single blocks still gets text and nothing else.
- A sponsor has something to point at that can be recognised without zooming to the block.
- Maintainers must look at every image before it is merged. The right to refuse or remove a sponsor (ADR 0024, item 5) covers the logo.
- A new kind of file from outside enters the repository. It sits under `/sponsors/`, which `CODEOWNERS` already protects and no parcel may touch.
- A plate costs more than its bricks would at the per-brick prices. The blocks of every listed plate must therefore be held back from text sponsorship from the day the list is published, or the same wall could be bought for less.
- Only maintainers build in the Keep, so a plate there fills slowly. A sponsor must be told this before paying.
- Work this needs before anything is sold: the plate list and its validation, two new keys in a sponsor file (the plate and the logo), the allocator change, drawing on the map, the sponsor page, and `docs/sponsoring.md`.
- Item 11 lets a sale move where work is drawn. If that ever looked like a say over the roadmap, it would break ADR 0024, item 2. The allocator must take only the place from a plate and never the choice or order of epics.

## Alternatives considered

- **Stay with text.** Safest and already built. It leaves the largest sponsors with a label they are unlikely to pay much for.
- **A logo on any sponsored block.** One block is 10 by 10 cells, too small for a logo to be read. Thousands of possible images would each need review, and the map would fill with them.
- **Sell logo size by brick count, anywhere.** At the per-brick prices the same money buys fifty times more bricks in the Yard than in the Keep, so the largest logos would sit in the outer ring and the map would read as a billboard. Fixed sizes and a 5% limit prevent that.
- **An image hosted by the sponsor.** It can change after it was reviewed, it lets the sponsor's server see every visitor, and it adds a third-party request to a site for a security-first project. Refused.
- **SVG in the repository.** Sharp at every size, but it can hold scripts and outside references, and cleaning it is a standing risk. A large PNG is sharp enough.
- **A logo made of the bricks' own colours.** A plate of 100 by 50 cells is too coarse for most logos, and it would replace the colours that show each brick's state.
- **Logos beside the map only.** Readable at once and quick to build, but it cuts the link between the sponsor and built work. It may be added to plates; it does not replace them.
