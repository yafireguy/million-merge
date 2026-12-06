# Task

Add `logbook digest <file>`: one report in three sections, for the person who is on call.
The full specification is `docs/digest.md`. Every rule in it counts.

This is too much for one session. There are three sections, each with its own rules and
its own tests. A session that does all of it runs long, and it ends in one large diff that
nobody reads with care.

So the work is split before any of it is done. The pieces are written down first, one note
per piece, and each piece is then done in a session of its own.

A first split was made, and two of its pieces were built before anyone tried to put them
together. Its notes are in `first-split/`, and the two pieces are on the branches
`first-try-by-agent` and `first-try-by-hour`. They are there to learn from. None of that
work is on `main`, and the split is made again from the start.

`logbook count` keeps working exactly as it does today. The decisions in `docs/decisions/`
still hold.
