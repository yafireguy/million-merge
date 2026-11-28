# 0005. Apache-2.0 with DCO sign-off

- Status: Accepted
- Date: 2026-11-27

## Context

Keep OS is meant to be embedded in other people's products, including commercial ones, and to be built by a very large number of contributors. The licence must be permissive, widely understood, and explicit about patents. The contribution process must record that each contributor had the right to submit their work without adding a legal step that stops beginners at the door.

Most contributions will be written with the help of AI coding agents. The project needs a clear position on who is responsible for such work.

## Decision

- The whole repository is licensed under **Apache License 2.0**.
- Every commit must carry a **Developer Certificate of Origin** sign-off (`git commit -s`), certifying that the contributor wrote the change or otherwise has the right to submit it under the project licence. There is no separate contributor licence agreement.
- **AI assistance is expected.** The person who opens the pull request is its author and is fully responsible for it: they must understand it, be able to explain it in review, and have the right to submit it. "The agent wrote it" is never an answer in review.
- Third-party code may only be added with a compatible licence, its notice preserved, and a maintainer's approval.

## Consequences

- Companies can adopt and extend Keep OS without legal friction, which is what makes sponsorship and a hosted offering possible.
- A competitor can also take the code and build a closed product. We accept that; the project's advantage is the community and the map, not the licence.
- DCO is a lighter record than a signed agreement. If the project ever wanted to relicense, it would need contributors' consent.

## Alternatives considered

- **MIT.** Simpler, but has no explicit patent grant.
- **AGPL or a source-available licence.** Protects against closed hosting, but stops most companies from adopting a security component at all.
- **A contributor licence agreement.** Gives the project more flexibility at the cost of a signing step for every one of a very large number of contributors.
