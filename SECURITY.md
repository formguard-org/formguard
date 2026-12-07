# Security policy

## Reporting a vulnerability

Please **do not open a public GitHub issue** for security problems.

Report privately by email to **mail@formguard.org**, with "Security" in the subject line.
You can also use GitHub's private vulnerability reporting on this repository ("Security" tab →
"Report a vulnerability"), if it is enabled.

Please include what is affected (package and version), how to reproduce it, and what an attacker
could do with it. We will acknowledge your report, keep you informed while we work on a fix, and
credit you in the release notes unless you prefer otherwise.

## Scope

- The browser script (`open/widget`), the WordPress plugin (`open/wordpress`), the server
  verifiers (`open/server-sdk/*`), the Google Tag Manager template (`open/gtm-template`) and the
  protocol (`open/spec`).
- The hosted check API (`api.formguard.org`) is operated by FormGuard; report issues with it to
  the same address.

Of particular interest: any way the full email address, or the content of message, password or
payment fields, could reach the API or a third party; forged or replayed verdict tokens being
accepted by a verifier; script injection through the inline messages.

## Supported versions

Security fixes are released for the latest published version of each package.
