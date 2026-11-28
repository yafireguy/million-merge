# Sessions: after the on-call week

- Date: 2026-10-06
- There: Priya, Tomas, Ines, Kofi
- Notes: Ines

## Priya's week

Priya was on call from 28 September to 4 October and used the prototype every night.

What worked: she could see in a few seconds whether the night was quiet. Five nights out of
seven, the output was the nightly job and nothing else, and she went back to sleep.

What did not work: the night of 3 October. The janitor went wrong at 01:20 and kept asking
for deletes until 03:05. The builder was running a long job over the same hours. The
prototype printed:

    session 1: 2026-10-03T00:58:31Z to 2026-10-03T03:41:09Z, 1904 calls

One line, for the worst night of the week. She could not see from it that there were two
agents, or which of them was the problem, or when the janitor started. She went back to
reading timestamps by eye, which is where we began in August.

She also said, without being asked, that leaving out the denied calls hid the very thing
she was looking for that night. Almost everything the janitor did was denied.

## The other nights

For completeness, the rest of her week, as she read it out:

- 28 and 29 September: the nightly job, one session each night, nothing else.
- 30 September: the nightly job, and a session of 14 calls at 04:12. A colleague in another
  time zone was testing something. Harmless, and good to see.
- 1 October: the nightly job ran twice, because somebody started it again by hand. Two
  sessions, 51 minutes apart. Priya could tell at a glance, which she liked.
- 2 October: quiet.
- 3 October: see above.
- 4 October: the nightly job, split into two sessions for the first time. One of its steps
  waited 11 minutes for a lock. Tomas: so even 10 minutes does not always keep it whole.

## What we talked about

No decisions today. Things people said:

- Kofi: this is the Wednesday afternoon problem from two weeks ago, on a night when it
  mattered.
- Tomas: the rules are what we agreed. One timeline, 10 minutes, denied calls out. The
  prototype does what the notes say.
- Ines: the 10 minutes came from one job, the nightly one. Is that job the right thing to
  tune the whole command for?
- Priya wants to think about it with real numbers in front of her and not in a meeting.

## A side note on the gap

Tomas tried three gaps on Priya's week after the meeting had started, on his laptop, while
we talked: 5 minutes gives 71 sessions, 10 minutes gives 52, 15 minutes gives 44. Nobody
could say which of the three numbers is the right one. Ines: that is the point, we are
choosing by feel. Not settled today.

## The trial

We agreed to stop arguing from single nights. Kofi exports the whole of October when the
month is over and puts it in the repository as `samples/2026-10-full.jsonl`. Everyone tries
the prototype on it, and tries their own idea on it too if they have one.

Tomas noted that the export tool does not promise the lines come out in time order. The
prototype assumes they do. To be checked on the real file.

## Actions

- Kofi: the October export, in `samples/`.
- Tomas: keep the prototype branch alive until the trial is done. Still not merged.
- Ines: write the specification, `docs/sessions.md`, once the trial is done.
- Ines: while she is at it, write down the output and error rules that every command
  should follow. We have re-argued them in three meetings now.
- Priya: says what she wants after she has seen the trial.

No next meeting planned. Ines sends the specification round when it is ready.
