# Prompt-to-preview benchmark

From a repository checkout with Node.js 22 or newer:

```sh
node scripts/benchmark-studio.mjs
```

The benchmark opens a fresh local Studio for each trial. It starts the
timer before submitting the prompt and stops after Studio returns the
preview frame and the app inside that frame returns the expected content.
For the negative case it stops after confirming Studio explains the
limitation and leaves the workspace without a draft. It makes no external
requests. An untimed check then verifies a request can be submitted to
the generated approval tracker. No application source files are created.

Example run, Node v24.22.3 on Linux x64, five trials per case:

| Prompt | Outcome | Median | Range | Follow-ups / edits |
| --- | --- | ---: | ---: | --- |
| Equipment Requests approval tracker | Preview ready | 6.9 ms | 4.6–33.7 ms | 0 / 0 |
| Club content site | Preview ready | 5.1 ms | 4.9–5.5 ms | 0 / 0 |
| Send email after checkout | Unsupported; no draft created | 3.3 ms | 2.3–4.7 ms | 0 / 0 |

These numbers measure the local HTTP path for known prompt shapes, not
human authoring time or browser rendering. They don't establish the
two-minute goal for complex apps, or measure any live model or production
release. The negative case is a check that unsupported requests aren't
quietly counted as successful previews.

## Browser timing protocol

Start Studio once, then use a fresh draft for each task. Give the tester
a goal, not the literal example prompt. Start the clock when they see the
goal. Stop only when the preview is visible in the browser and shows the
requested content or one representative action works. Run both examples
above and richer workflows once Studio supports them from intent. Record
each trial's elapsed time, browser and device, provider or offline mode,
follow-up prompts, manual edits, unsupported features, and outcome.
Report results separately by workflow and authoring mode. Keep failed
and incomplete runs in the report. Time production approvals separately.

## Scripted browser baseline

The optional browser driver is development-only; install it outside the
repository on Linux x64. It is not part of the Sintheto install or runtime.

```sh
driver="$(mktemp -d)"
npm --cache "$driver/.cache" --prefix "$driver" install --no-audit --no-fund playwright@1.65.2 @sparticuz/chromium@158.0.0
node scripts/benchmark-studio-browser.mjs "$driver" > browser-benchmark.json
```

The script drives the actual browser UI, opening a clean local Studio and
browser context for each attempt. The clock starts at the first interaction
with the flow and stops when the app content is visible within the iframe
or an unsupported request is confirmed. The script reports every attempt,
including failures. It blocks off-origin traffic. Untimed smoke checks also
submit a fictional approval request and navigate to a building's equipment
record list. No test requires editing a blueprint or creating app source.

December 6, 2026 run: Chromium 158.0.8127.0, Node v24.22.3, Linux x64,
five trials per row per viewport.

| Job | Outcome | Desktop 1280×720 median (range) | Phone 390×844 median (range) | Follow-ups / blueprint edits |
| --- | --- | --- | --- | --- |
| Equipment approval tracker | Preview | 262 ms (199–488) | 224 ms (207–252) | 0 / 0 |
| Community Club content site | Preview | 427 ms (216–483) | 254 ms (208–318) | 0 / 0 |
| Multi-building maintenance | Preview | 709 ms (578–1,165) | 628 ms (616–779) | 1 / 0 |
| Email after checkout | Unsupported; no draft | 103 ms (101–111) | 120 ms (109–129) | 0 / 0 |

Result: 30 previews, 10 expected refusals, no failures or off-origin
requests in the measured run. Guided maintenance includes one permission
answer and one fictional identity selection. The phone is a Chromium
viewport with touch emulation, not a physical iOS or Android device.

This is a repeatable UI baseline, not a human 1–2 minute result. It excludes
reading, typing speed, live-model latency, tool switching, production
sign-in, and release approval. Run the human protocol above with an author
and approved provider before making a general intent-to-preview claim.

## Run a moderated trial

Run the facilitator script from a terminal. It starts clean, offline Studio
on the local machine, prints its address, and outputs one JSON report to
standard output. Run it once per job and participant.

```sh
node scripts/benchmark-studio-moderated.mjs approval >> studio-trials.jsonl
# Also run: content, maintenance, and email
```

1. Before timing, open the printed address in the participant's browser.
   Record browser and viewport or device, not their name. Don't demonstrate
   the solution or show a copy-ready prompt. Only use fictional data.
2. Press Enter to reveal the task brief and begin timing. Let the author
   decide how to do it. Include reading, prompt composition, questions,
   Studio edits, and preview navigation in the recorded time.
3. Stop as soon as the requested behavior is visible, the app clearly refuses
   an unsupported request without making a draft, or the participant stops.
   Use the acceptance check that the script now reveals. Record an incorrect,
   incomplete, late, or assisted attempt rather than removing it.
4. Report each job separately. Count follow-up answers or retries, manual edits
   using Studio controls, manual JSON/source edits, and any facilitator hints.
   A verified preview in less than 120 seconds with zero hints and no
   manual JSON/source edits qualifies for the offline target. An expected
   refusal is a separate outcome, not a fast preview.

The script checks for the preview shell and actual app responses, or an
offline refusal and an empty Studio. Browser visibility and whether the app
does what was asked still need a human observer. The script records neither
prompt or form text nor record details. It's intentionally offline and
does not authenticate to a provider or publish anything. Report production
sign-in, approvals, and any later live model timing separately.

**Harness verification, December 7, 2026:** Chromium 131 on Linux x64 at
1280 × 720 and 390 × 844 returned six working previews and two expected
refusals across the four tasks. These were explicitly tagged
`scripted-rehearsal`; no elapsed times from these runs qualify as human data.
A test also checks that entering “preview” without opening an app cannot pass.
The human and authorized live-provider results are still unmeasured.
