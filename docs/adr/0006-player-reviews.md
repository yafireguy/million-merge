# 0006. Players review each other, and the right to review is earned

- Status: Accepted
- Date: 2026-11-27

## Context

ADR 0004 says every parcel gets two reviews. It does not say whose reviews count, and GitHub's own "required approvals" setting counts only people with write access, which here means maintainers. With one maintainer, every merge waits for one person to read every diff. That does not survive the first busy week, let alone a million parcels.

Letting anyone's approval count is not an answer either. A second account costs nothing, so two free accounts could approve each other's work.

## Decision

A review **counts** toward a merge when all of these hold:

1. It is an approval on the pull request's current head commit. A push after the approval sets it aside until the reviewer looks again.
2. The reviewer is not the author.
3. The reviewer has earned it: they have at least as many merged parcels as the parcel's ring asks of a builder, and never fewer than one.

| Ring | Merged parcels a reviewer needs | What makes a pull request ready to merge |
|---|---|---|
| 3 The Yard | 1 | Two counting reviews |
| 2 Outer Ward | 3 | Two counting reviews |
| 1 Inner Ward | 10 | A maintainer's approval; player reviews are welcome and do not replace it |
| 0 The Keep | Maintainers only | A maintainer's approval |

Further rules:

- A maintainer's approval is enough on its own in any ring.
- A request for changes from anyone whose approval would count blocks the merge until that person reviews again.
- A player's **first** merged parcel is always read by a maintainer, because that merge is what gives the account the right to review.
- Maintainers still press the merge button. For Ring 3 and Ring 2 they check that the Gate is green and that two reviews count, and read a sample of the diffs in full. They may set any review aside.
- The rules are a pure function of public data: the reviews on the pull request and the parcel files on `main`. They live in `tools/lib/reviews.mjs`, and `node tools/reviews.mjs` prints the verdict for one pull request or for all of them.

How to review is in [docs/reviewing.md](../reviewing.md).

## Consequences

- Review capacity grows with the number of players who have merged something, not with the number of maintainers.
- A sock-puppet account must first land a real parcel that a maintainer reads. That is a cost, not a wall: two patient colluders can still approve each other, which is why maintainers sample merged work and why the inner rings keep a maintainer in the path.
- On day one nobody but maintainers qualifies. The maintainer reviews everything until the first players have a merge each. This is expected.
- Counting reviews is not yet a required status check. Until it is, a maintainer runs the command before merging.
- **Review credit.** ADR 0004 promises that review is credited. Everybody whose approval counted for the merged commit is written down in `map/reviews.json`, and shown on the map and on their page. The site's build looks up what is new and shows it without anybody's help. A maintainer commits the file now and then, so that the record does not depend on GitHub. An approval that did not count gets no credit: otherwise approving everything would be a way up the page.

## Alternatives considered

- **GitHub's required approvals.** Counts only people with write access. Giving write access to reviewers would hand them the merge button too.
- **Anyone's approval counts.** Free to fake with a second account.
- **A reviewer role granted by hand.** Does not scale, and puts a person's judgment where a count from the repository will do.
- **A bot that merges on two counting reviews.** Removes the last human step. Worth revisiting once the rules have run on real pull requests for a while; not before.
