# Security

Keep OS is security-first, and it is **not** secure yet. It has not been independently audited. Do not rely on it to protect anything real.

## Reporting a vulnerability

There are two kinds of finding, and they are handled differently.

**A way to break Keep OS's own rules** (escape a capability, forge a token, tamper with the audit log undetected, bypass a hook or the policy engine). This is exactly what the project wants found. It is not secret, because nothing real depends on Keep OS yet. Open an issue with a minimal reproduction. A reproducible attack becomes a parcel in the attack corpus, with your name on the brick.

**A problem in the project's infrastructure** (the CI workflows, the published site, the repository settings, a malicious dependency, or anything that could harm players or their machines). Report this privately: use **Report a vulnerability** under the repository's Security tab. Please do not open a public issue. You will get a reply within seven days.

## What players should know

- Parcels ask you to run commands on your own machine. Read a parcel's `accept` commands before running them, as you would any script.
- Pull requests from forks run in CI with a read-only token and no secrets.
- Never put an API key, token or password in a parcel, a pull request or an issue.
