# The log format

One JSON object per line. Blank lines are allowed and mean nothing.

| Field | Type | Meaning |
|---|---|---|
| `seq` | integer, 0 or more | Position in the log |
| `at` | string | When the call was made, ISO 8601 in UTC, e.g. `2026-11-02T09:15:04Z` |
| `agent` | string | The agent that made the call |
| `call` | string | What it tried to do, e.g. `fs.read` |
| `allowed` | boolean | Whether it was allowed |
| `reason` | string | Why it was denied. Only present when `allowed` is `false` |

Example:

    {"seq":0,"at":"2026-11-02T09:15:04Z","agent":"researcher","call":"fs.read","allowed":true}
    {"seq":1,"at":"2026-11-02T09:15:06Z","agent":"researcher","call":"net.fetch","allowed":false,"reason":"capability"}

A line is **not valid** when it is not JSON, or when `at`, `agent`, `call` or `allowed` is
missing or has the wrong type. Line numbers start at 1 and count every line in the file,
blank ones included.
