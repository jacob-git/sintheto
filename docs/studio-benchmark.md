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
