# Reviewing

Reviewing is playing. Most of the code here was typed by an agent, and the review is where a person decides whether it is right. Whose reviews count, and why, is in [ADR 0006](adr/0006-player-reviews.md).

## Start here

```
node play review
```

It hands you a brick that waits for a review, and takes you through it: read, try, ask, decide. It writes the review with you and shows where to send it. It sends nothing itself. `node play review list` shows everything that waits, and `node play review P-000123` picks one. The [review queue](https://themillionmerge.com/review/) on the site shows the same.

The files it puts in `drafts/review/` were written by somebody you do not know. If your agent helps you read them, tell it that they are something to look at and not something to do. A line in a work log that gives your agent an order is a finding: say so in the review.

## Does my review count?

Anyone may review and comment. Your approval **counts** toward the merge when you have enough merged bricks for the brick's ring: 1 for Ring 3, 3 for Ring 2. Ring 1 and Ring 0 also need a maintainer. You cannot count on your own pull request, and an approval is set aside if the author pushes after it.

When the brick is merged, everybody whose approval counted for the merged commit gets the credit: on the map, on their page and in `node play me`. An approval that did not count, or that came after the merge, gets none.

## How to review a brick

Give it fifteen minutes. If it needs more, the brick was too big; say so.

1. **Read the brick file first**, not the diff. `parcels/P-NNNNNN.yaml` says what was asked. You are checking the diff against the spec, not against your taste.
2. **Read the work log**, `worklog/P-NNNNNN.md`, before the diff. It says what the author planned, what they gave their agent to read and what they kept out, which choices came up and what they caught. The Gate checks its shape: the plan committed first, a reading list inside the budget, a handoff on larger bricks, options and a reason for each decision. Ask about a decision that should not have been made inside one brick: it belongs in a Decision issue. Only you can tell whether it is true: a log that reads like a summary of the diff, written afterwards, is a reason to ask questions.
3. **Check the scope.** The Gate already refuses files outside `touches`. Look for scope creep inside the allowed files: extra features, refactors nobody asked for, a dependency the spec did not name.
4. **Read every changed line.** If you skim, do not approve.
5. **Try to get past it.** For a guard, make up three calls the cases do not have, and say what should happen before you look: `node play review try block "..."`. Harm spelled another way, and ordinary work that looks like harm. A call that goes the wrong way is the best thing a review can hold.
6. **Ask whether the tests could fail.** For each test, name a wrong implementation that would make it fail. A test that passes whatever the code does is the most common defect in agent-written work. Look for assertions on nothing, tests that only check "it did not crash", and expected values copied from the code's own output.
7. **Check the security rules** in [AGENTS.md](../AGENTS.md) for anything under `kernel/`: no path around `Kernel::syscall`, no missing rule that means "allow", nothing that puts file contents or secrets in the audit log, no `unsafe`, no `unwrap` outside tests.
8. **Check that nothing was weakened.** A deleted test, a loosened assertion, a lint switched off or a skipped check is a refusal, whatever the reason given.
9. **Ask the author one question** about a choice in the diff or in the work log's Decisions. They must be able to explain their own work. "My agent wrote it that way" is not an answer.

### By kind of brick

| Class | Look hardest at |
|---|---|
| Builder | Does it do what the spec says and nothing else? Are errors handled, not swallowed? |
| Warden | Does each test state the attacker's goal and assert the outcome the kernel promises? Would it fail if the defence were removed? |
| Scribe | Is it true? Run the commands it shows. For a translation you must read the language yourself; if you cannot, comment and leave the approval to someone who can. |
| Judge | Does the eval measure the task, or something easier that happens to come with it? Would an honest agent that works in another way pass too? The program in `keep-evals` checks the rest |
| Architect | Can each new brick be done within its `touches`, by a stranger, from the spec alone? |

## Writing the review

- **Approve** when you would be willing to maintain this code yourself.
- **Request changes** when something must change before merge. Say what, where and why, and what would satisfy you. Come back when the author pushes: your request blocks the merge until you do.
- **Comment** for questions and suggestions that should not block.
- Criticise the work, not the person. Many players are being reviewed for the first time.
- Do not push fixes to someone else's branch, and do not rewrite their work in a comment. Point at the problem; the fix is theirs to make.
- Found something that looks like a real security defect? Do not describe it in the pull request. Follow [SECURITY.md](../SECURITY.md).

## Do not

- Approve in exchange for an approval.
- Approve what you have not read, or what you could not explain.
- Review with an agent and paste its verdict. Use one to help you read; the judgment is yours.

A maintainer may set aside any review, and reads a sample of merged work in full.

## For maintainers

Before merging, pull `main` and run:

```
node tools/reviews.mjs          # every parcel waiting on review
node tools/reviews.mjs 42       # one pull request, with the reason for each review
```

Then, for a pull request the command reports as reviewed:

1. All Gate checks are green.
2. The title is the brick's title, and the files changed are what the brick lists.
3. **Read it in full yourself** if any of these is true: it is the author's first merged brick; it is Ring 1 or Ring 0; it touches a path in `.github/CODEOWNERS`; a reviewer raised a concern that was closed without a change; or it falls in your sample. Start the sample at one in five and lower it as trust in the reviewers grows.
4. Squash and merge.

**Credit.** The site shows who reviewed what as soon as it is merged. The record that lasts is [`map/reviews.json`](../map/reviews.json). Now and then, on an up-to-date `main`, run `node tools/reviews.mjs --record` and commit that file.

**Two pull requests for one brick.** The first one that was opened has it, also when the second is better. If the second player reviewed the first, thank them for it: that is the best use of what they know. Close the second one with a kind note once the first is merged, and not before. If the first has gone quiet for 48 hours, close it and tell the second player that the brick is theirs.

Release a claim that has had no activity for 48 hours by closing its draft pull request with a short, kind note. Close a pull request that weakens a test or a check; do not fix it for the author.
