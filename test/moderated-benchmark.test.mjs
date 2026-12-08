import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';

async function trial(job, witnessed, act = async () => {}) {
  const processPath = new URL('../scripts/benchmark-studio-moderated.mjs', import.meta.url);
  const child = spawn(process.execPath, [processPath.pathname, job, '--rehearsal'], { stdio: 'pipe' });
  let prompts = '', output = '';
  child.stderr.on('data', chunk => { prompts += chunk; });
  child.stdout.on('data', chunk => { output += chunk; });
  const closed = once(child, 'close');
  const waitFor = async text => {
    for (let count = 0; !prompts.includes(text) && count < 300; count++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.ok(prompts.includes(text), prompts);
  };
  try {
    await waitFor('Record only browser');
    const [url] = prompts.match(/http:\/\/127\.0\.0\.1:\d+\/__sintheto\/studio/);
    child.stdin.write('Synthetic HTTP trial\n\n');
    await waitFor('Press Enter to stop the clock.');
    await act(new URL(url));
    child.stdin.end('\n' + witnessed + '\n0\n0\n0\n0\n');
    assert.deepEqual(await closed, [0, null], prompts);
    return JSON.parse(output);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
  }
}

test('moderated timing keeps scripted trials out of human evidence and requires an actual preview', async () => {
  const report = await trial('approval', 'preview');
  assert.equal(report.mode, 'scripted-rehearsal');
  assert.equal(report.outcome, 'unverified');
  assert.equal(report.evidence.previewAppLoaded, false);
  assert.equal(report.unassistedWithinTwoMinutes, null);
  assert.ok(report.elapsedSeconds >= 0);
  const evidence = await trial('approval', 'preview', async url => {
    const request = await fetch(url + '/draft', { method: 'POST', headers: { origin: url.origin },
      body: new URLSearchParams({ revision: '0', goal: 'Create an approval tracker called "Equipment Requests" for "Equipment needed"' }), redirect: 'manual' });
    assert.equal(request.status, 303);
    const preview = await fetch(url.origin + '/__sintheto/preview');
    const [, path] = (await preview.text()).match(/iframe[^>]* src="([^"]+)"/);
    assert.equal((await fetch(url.origin + path)).status, 200);
  });
  assert.equal(evidence.outcome, 'preview');
  assert.equal(evidence.evidence.previewAppLoaded, true);
});

test('an unsupported request is not reported as a preview', async () => {
  const report = await trial('email', 'unsupported', async url => {
    const response = await fetch(url + '/draft', { method: 'POST', headers: { origin: url.origin },
      body: new URLSearchParams({ revision: '0', goal: 'Send an email after checkout' }), redirect: 'manual' });
    assert.equal(response.status, 422);
    await response.text();
  });
  assert.equal(report.evidence.offlineRefusal, true);
  assert.equal(report.evidence.studioStillEmpty, true);
  assert.equal(report.outcome, 'unsupported');
  assert.equal(report.unassistedWithinTwoMinutes, null);
});
