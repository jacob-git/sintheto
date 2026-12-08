import { once } from 'node:events';
import { performance } from 'node:perf_hooks';
import { createInterface } from 'node:readline';
import { previewPath, studioPath } from '../src/application.mjs';
import { createStudioServer } from '../src/studio.mjs';

const jobs = {
  approval: {
    expected: 'preview',
    brief: 'The equipment team needs a desk called Equipment Requests. Staff describe the equipment they need, and a reviewer can make a decision.',
    check: 'Confirm the Equipment Requests preview accepts one fictional equipment request and shows its new row.'
  },
  content: {
    expected: 'preview',
    brief: 'The Community Club wants a small website. Visitors should see that practice is on Saturday.',
    check: 'Confirm the Community Club preview displays the Saturday practice notice.'
  },
  maintenance: {
    expected: 'preview',
    brief: 'A facilities team needs to track equipment repairs in several buildings. Only a maintenance supervisor should review a repair and return the equipment to service.',
    check: 'Confirm the maintenance preview opens with a fictional identity and the equipment view shows more than one building. Do not use real equipment or staff data.'
  },
  email: {
    expected: 'unsupported',
    brief: 'A shop wants the app to send an email after checkout.',
    check: 'Confirm Studio explains that the request is unsupported and did not create a draft. Do not add a connector or send an email.'
  }
};

const [job, ...flags] = process.argv.slice(2);
const rehearsal = flags.length === 1 && flags[0] === '--rehearsal';
if (!Object.hasOwn(jobs, job) || flags.length && !rehearsal || !rehearsal && !process.stdin.isTTY) {
  console.error('Usage: node scripts/benchmark-studio-moderated.mjs <approval|content|maintenance|email> [--rehearsal]. Human trials require a terminal.');
  process.exit(2);
}
const { expected, brief, check } = jobs[job];
const server = createStudioServer();
const terminal = createInterface({ input: process.stdin, output: process.stderr, terminal: Boolean(process.stdin.isTTY && process.stderr.isTTY) });
const interrupt = () => terminal.close();
terminal.on('SIGINT', interrupt);
process.on('SIGINT', interrupt);
const lines = terminal[Symbol.asyncIterator]();
const say = prompt => process.stderr.write(prompt + '\n');
async function ask(prompt) {
  say(prompt);
  return (await lines.next()).value?.trim();
}
async function counter(prompt) {
  for (;;) {
    const input = await ask(prompt + ' (0 or more; use 0 if none)');
    if (input === undefined) return null;
    if (/^\d{1,3}$/.test(input)) return Number(input);
    say('Enter a whole number.');
  }
}
const trial = {
  recordedAt: new Date().toISOString(), mode: rehearsal ? 'scripted-rehearsal' : 'moderated-human',
  authoring: 'offline', job, expected, browserAndDevice: null, elapsedSeconds: null,
  outcome: 'incomplete', verifiedByObserver: false, evidence: {
    reviewLoaded: false, previewAppLoaded: false, offlineRefusal: false, studioStillEmpty: null
  },
  followUps: null, manualUiEdits: null, blueprintEdits: null, facilitatorHints: null,
  unassistedWithinTwoMinutes: null
};
let running = false;
let start;
// Record only the presence of expected runtime responses, not browsing
// history, prompts, page URLs, form bodies, or any record data.
server.prependListener('request', (req, res) => {
  if (!running) return;
  const route = req.url?.split('?')[0];
  res.once('finish', () => {
    if (!running) return;
    if (req.method === 'GET' && res.statusCode === 200) {
      if (route === previewPath) trial.evidence.reviewLoaded = true;
      else if (trial.evidence.reviewLoaded && /^\/[a-z][a-z0-9-]*(?:\/|$)/.test(route ?? '')) trial.evidence.previewAppLoaded = true;
    }
    if (req.method === 'POST' && route === studioPath + '/draft' && res.statusCode === 422) trial.evidence.offlineRefusal = true;
  });
});

const listening = once(server, 'listening');
server.listen(0, '127.0.0.1');
try {
  await listening;
  const studioUrl = 'http://127.0.0.1:' + server.address().port + studioPath;
  say('Open this fresh, offline Studio in the participant’s browser: ' + studioUrl);
  const device = await ask('Record only browser, version, and device or viewport. Do not enter participant names.');
  if (device) {
    trial.browserAndDevice = device.slice(0, 100);
    if (await ask('When Studio is open and the participant is ready, press Enter to reveal the brief and start timing.') !== undefined) {
      running = true;
      start = performance.now();
      say('TASK: ' + brief);
      say('Stop after the requested preview visibly works, after Studio refuses without a draft, or when the participant stops.');
      const observed = await ask('Press Enter to stop the clock.');
      running = false;
      trial.elapsedSeconds = Number(((performance.now() - start) / 1000).toFixed(2));
      if (observed !== undefined) {
        say('Acceptance check: ' + check);
        const result = await ask('Enter observed outcome: preview, unsupported, incorrect, or incomplete.');
        const recorded = ['preview', 'unsupported', 'incorrect', 'incomplete'].includes(result) ? result : 'incomplete';
        if (expected === 'unsupported') {
          const studio = await fetch(studioUrl, { signal: AbortSignal.timeout(2000) });
          trial.evidence.studioStillEmpty = studio.ok && /<h2>No draft yet<\/h2>/.test(await studio.text());
        }
        const evidence = expected === 'preview' ? trial.evidence.previewAppLoaded :
          trial.evidence.offlineRefusal && !trial.evidence.reviewLoaded && trial.evidence.studioStillEmpty;
        trial.verifiedByObserver = !rehearsal && recorded === expected && evidence;
        trial.outcome = recorded === expected && !evidence ? 'unverified' : recorded;
        if (trial.outcome === 'unverified') say('The expected Studio response was not observed. This trial does not count as a pass.');
        trial.followUps = await counter('Follow-up answers or prompt retries');
        trial.manualUiEdits = await counter('Manual blueprint changes using Studio controls');
        trial.blueprintEdits = await counter('Manual JSON or source edits');
        trial.facilitatorHints = await counter('Hints given by the facilitator');
        if (!rehearsal && [trial.followUps, trial.manualUiEdits, trial.blueprintEdits, trial.facilitatorHints].every(Number.isInteger)) {
          trial.unassistedWithinTwoMinutes = trial.outcome === 'preview' && expected === 'preview' &&
            trial.elapsedSeconds < 120 && trial.blueprintEdits === 0 && trial.facilitatorHints === 0;
        }
      }
    }
  }
} finally {
  running = false;
  terminal.close();
  process.removeListener('SIGINT', interrupt);
  if (server.listening) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  console.log(JSON.stringify(trial));
}
