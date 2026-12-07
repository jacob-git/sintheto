# Support and issue reporting

Use the channels and checklist below when reporting bugs, asking deployment questions, or escalating security concerns.

## Reporting a bug or operational issue

- Open an issue in the private repository tracker (or contact the repository maintainer listed in your deployment handoff if using an offline private tarball build).
- Follow [CONTRIBUTING.md](../CONTRIBUTING.md) before sending code changes (`npm test` must pass cleanly with zero unapproved third-party dependencies).
- Attach only redacted diagnostic details:
  1. Node.js version (`node -v`), OS/architecture, and the Sintheto commit or package version.
  2. Output of `node src/cli.mjs validate <apps-dir>` and `node src/cli.mjs catalog`.
  3. Any relevant `x-correlation-id`, sanitized `onDiagnostic` / `createIncidentMonitor` JSON event lines, and release trace (`traceReleaseAndActions`).
  4. Minimal synthetic JSON blueprint reproducing the issue (no real customer records, cookies, tokens, or connection secrets).

## Security issues

Do not file suspected vulnerabilities in public issue threads. Follow [SECURITY.md](../SECURITY.md) and the [data & security operating policy](data-security-policy.md) to report privately to the project owner with synthetic reproduction steps and redacted identifiers.
