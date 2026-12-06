# Evaluate authoring before enabling a provider

From a checkout, run:

```sh
node scripts/evaluate-authoring.mjs
```

The JSON report records the catalog hash, request field names and sizes,
steps, adapter requests, follow-ups, corrections, rejected responses,
whether preview started, and elapsed time. The scenarios are enforced in
`npm test`. They use the actual authoring validator, built-in catalog and
loopback preview server, but the adapter returns scripted answers. There
are no external requests, accounts, or credentials. A scripted refusal
does not demonstrate that a model would detect the same limitation.

## Offline baseline

One run on Node v24.22.3, using the repository's synthetic examples:

| Job | Observed outcome | Adapter requests | Follow-ups | Corrections | Elapsed |
| --- | --- | ---: | ---: | ---: | ---: |
| Rename Northline starter | Preview; app and action IDs unchanged | 1 | 0 | 0 | 64.5 ms |
| Change routing to $10,000 | Preview; $9,999 routes to Standard and $10,000 routes to Escalated | 1 | 0 | 0 | 42.3 ms |
| Clarify an ambiguous team app | Asked page vs. tracker; supplied a more specific goal and reached preview | 2 | 1 | 0 | 12.0 ms |
| Request card payments | Capability absent; refusal without a preview | 1 | 0 | 0 | 1.3 ms |
| Repair invalid output | Blank heading rejected; one guided correction reached preview | 1 | 0 | 1 | 6.8 ms |
| Apply an edit with a stale fingerprint | Refused; no preview created from stale output | 1 | 0 | 0 | 2.1 ms |

These measurements include local validation and loopback preview assertions
where applicable. They exclude model latency, browser interaction, and
human deliberation. They do not substantiate the two-minute authoring goal.

## What the configured adapter can see

The version 1 request consists of the prompt (`goal`), whether this is a
create or edit (`mode`), the installed capability catalog and schemas,
instructions and response contract, plus the complete selected blueprint
and its fingerprint for edits. For a new app, both base fields are null.
An edit can expose its embedded labels, role names, rules and connector
references. Stored rows, saved revision history, runtime credentials and
session cookies are not collected by the authoring contract. Do not put
private data or secrets into the prompt or blueprint. The measured sample
requests were about 22–27 KB before any provider-specific wrapper.

Studio's existing configured-model button describes the create payload
before submission. The exact-payload review and explicit connection
lifecycle for live providers remain part of SIN-413. An adapter is host
code; the host must make sure it forwards only the approved request to
the named destination.

## Live evaluation gate (not yet run)

1. Obtain authorization for a specific provider/model and configure it
   with test credentials outside the blueprint. Inspect the exact request
   and use only these synthetic jobs. Record the provider, model/version,
   date and catalog hash.
2. Run at least three fresh sessions for each job. Time from first prompt
   submission to a runnable preview or clear refusal. Keep clarification
   turns, correction attempts, validation/API failures and human waiting
   time visible, even when the job fails.
3. Verify the outcome, not just valid JSON. Check only the requested fields
   changed on edits; submit both Northline boundary amounts; require a
   meaningful follow-up for ambiguity; refuse unsupported capabilities
   without inventing them. Separately inject invalid/stale output to test
   repair and rejection when the live model doesn't produce those errors.
4. Record accepted, corrected, refused and failed counts, median and range
   for completed sessions, and unresolved errors. Do not include raw
   prompts or payloads in reports from private workspaces. Do not mix
   scripted and live results or count failed attempts as previews.
