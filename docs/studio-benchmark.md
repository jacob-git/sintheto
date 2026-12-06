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
