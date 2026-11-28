# Bug: `busiest` counts more calls than any hour has

Reported by Tomas, who looks after the nightly agents.

> I wanted to know when the agents were busiest over the last two nights, so I ran:
>
>     node bin/logbook.mjs busiest samples/two-days.jsonl
>
> It printed:
>
>     2026-11-02T09:00Z 7
>
> That cannot be right. I went through the file by hand and no hour has 7 calls in it.
> The most I can find in any one hour is 4.
>
> Probably a timezone thing. I am not in UTC, and the tool should convert the times to
> local time before it counts them.
