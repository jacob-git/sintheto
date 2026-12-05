import assert from 'node:assert/strict';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';
import { createStudioServer } from '../src/studio.mjs';

const studio = '/__sintheto/studio';
const cases = [
  {
    name: 'approval tracker',
    goal: 'Create an approval tracker called "Equipment Requests" for "Equipment needed"',
    page: '/equipment-requests',
    content: /Equipment needed/
  },
  {
    name: 'content site',
    goal: 'Create a website called "Club" with "Practice is on Saturday."',
    page: '/club',
    content: /Practice is on Saturday\./
  },
  {
    name: 'unsupported email automation',
    goal: 'Send an email after checkout',
    reason: /offline author supports/
  }
];

async function runCase(scenario) {
  const server = createStudioServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const base = 'http://127.0.0.1:' + server.address().port;
    const request = (path, options) => fetch(base + path, { signal: AbortSignal.timeout(120_000), ...options });
    const read = async (path, status = 200, options) => {
      const response = await request(path, options);
      const body = await response.text();
      assert.equal(response.status, status, scenario.name + ': ' + path);
      return body;
    };
    assert.match(await read(studio), /No draft yet/);
    const start = performance.now();
    const result = await read(studio + '/draft', scenario.page ? 303 : 422, {
      method: 'POST', redirect: 'manual', headers: { origin: base },
      body: new URLSearchParams({ revision: '0', goal: scenario.goal })
    });
    if (scenario.page) {
      assert.match(await read(studio), /Open preview/);
      const preview = await read('/__sintheto/preview?device=phone');
      assert.match(preview, /Phone app preview/);
      assert.ok(preview.includes('src="' + scenario.page + '"'));
      assert.match(await read(scenario.page), scenario.content);
    } else {
      assert.match(result, scenario.reason);
      assert.match(await read(studio), /No draft yet/);
    }
    const elapsedMs = performance.now() - start;
    if (scenario.page) assert.ok(elapsedMs < 120_000, 'Preview exceeded the two-minute limit');
    if (scenario.name === 'approval tracker') {
      await read(scenario.page + '/requests', 303, {
        method: 'POST', redirect: 'manual', headers: { origin: base },
        body: new URLSearchParams({ text: 'Tripod request' })
      });
      assert.match(await read(scenario.page), /Tripod request/);
    }
    return elapsedMs;
  } finally {
    await new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    });
  }
}

const trials = 5;
console.log('Studio HTTP benchmark | ' + process.version + ' | ' + process.platform + '/' + process.arch);
for (const scenario of cases) {
  const samples = [];
  for (let trial = 0; trial < trials; trial++) samples.push(await runCase(scenario));
  samples.sort((a, b) => a - b);
  console.log(scenario.name + ': ' + (scenario.page ? 'preview ready' : 'rejected as expected') +
    ' | median ' + samples[2].toFixed(1) + ' ms | range ' + samples[0].toFixed(1) +
    '–' + samples.at(-1).toFixed(1) + ' ms | ' + trials + ' fresh drafts, 0 follow-ups, 0 edits');
}
