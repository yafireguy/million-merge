# Deciding in writing

An agent makes dozens of choices in an hour and tells you about few of them. Each one is small. Together they are the design. This page is about catching those choices, and about what to do with the ones that are too big for your parcel.

Decisions come in three sizes.

| Size | Example | Where it is written |
|---|---|---|
| Inside your parcel | "Does an empty file count as zero or as an error?" | The Decisions part of your work log |
| Bigger than your parcel | "Should every driver re-check paths?" | A decision issue, then a decision parcel |
| A decision parcel | "Which runtime hosts drivers?" | A decision record in `docs/adr/` |

## In the work log

Every work log has a Decisions part. Before you call the work finished, ask your agent:

```text
List every choice you made that the plan did not settle. For each one: the options you saw,
the one you picked, and why. Include the ones you think are obvious.
```

Read the list against the diff. Agents leave things out, and the ones left out are often the ones that matter: a default value, an error that is swallowed, a public name. Then write each one down yourself:

```markdown
### Does an empty file count as zero or as an error?
- Options: zero; an error
- Picked: zero
- Why: the caller adds counts up, and an error would stop the sum
```

If the plan really did settle everything, write `None.` The Gate checks the shape: a question, at least two options, a pick and a reason. It cannot check that the reason is yours. Your reviewer will ask.

## When it is bigger than your parcel

Stop when a choice passes any of the four tests in the [decision record guide](adr/README.md): it is hard to reverse, it binds other parcels, a capable newcomer would have done the opposite, or people will argue about it again.

Do not let the agent settle it in code. An agent asked to "make it work" will pick an answer and build on it, and the next two hundred parcels inherit a decision nobody made.

1. Open a **Decision** issue. Say what the question is, where you met it, and the options you see.
2. In your work log, under Decisions, write the question and that you raised it.
3. Finish your parcel with the narrowest thing that works inside its `touches`, or wait. Say which in the log.

A maintainer turns the question into a decision parcel and reserves a number for its record. A parcel that should not be built before the answer is known gets an `after` line naming that record, and the Gate holds it until the record is accepted:

```yaml
after:
  - docs/adr/0017-budgets.md
```

## Writing a decision record with an agent

A decision parcel asks for one file: a record in `docs/adr/` with status Proposed. The agent is good at laying out the ground. The choice is yours.

1. **Start from the question.** Give the agent the parcel's `context` files and the question. Do not give it your answer yet.
2. **Ask for options with evidence.** For each option: what in the code or the existing records it fits, what it breaks, and what it costs. Ask for the file that shows each claim.
3. **Check every file it names.** Open them. Agents cite lines that do not say what they claim, and a record built on one is wrong in a way no reviewer can see.
4. **Ask for the best case for the option you are about to reject.** If you cannot answer it, you are not ready to choose.
5. **Choose, and write the Decision yourself.** The first sentence says what we will do. A reader who stops there should know the rule.
6. **Write what it costs.** Consequences name what gets harder and what the project is now committed to. A record with only good news has left something out.
7. **Keep it to one decision.** If it needs more than 900 words, it is usually two.

Check the shape before you push:

```bash
node tools/check-doc.mjs docs/adr/0042-your-title.md --adr --status Proposed --max-words 900
```

The check sees a numbered title, a status, a date, the four sections with something in each, and at least two alternatives that say why they lost. It cannot tell a good decision from a bad one.

## After the merge

A merged record is a proposal. A maintainer changes its status to Accepted, and from then on it binds new work: parcels list it under `context`, and agents read it before they plan. To change a decision, write a new record that supersedes the old one.
