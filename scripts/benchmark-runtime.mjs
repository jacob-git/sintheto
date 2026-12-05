import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { publishRelease, releaseDefinitions } from '../src/releases.mjs';
import { createAppServer } from '../src/server.mjs';
import { createFileStorage } from '../src/storage.mjs';

const paginate = process.argv.includes('--paginate');
const cases = [
  { apps: 5, history: 1, rows: 100, concurrency: 4 },
  { apps: 25, history: 10, rows: 1000, concurrency: 8 },
  { apps: 50, history: 20, rows: 5000, concurrency: 16 }
];

async function fixture(root, config) {
  const drafts = join(root, 'drafts');
  const directory = join(root, 'releases');
  const registry = createBuiltinRegistry();
  const storage = createFileStorage(join(root, 'records'));
  await mkdir(drafts);
  const blueprint = i => ({
    version: 1, id: 'desk-' + i, title: 'Operations Desk ' + i,
    blocks: [
      { type: 'text', heading: 'Operations', body: 'Synthetic scale benchmark.' },
      { type: 'workflow', id: 'requests', heading: 'Requests', fieldLabel: 'Request',
        initial: 'submitted', ...(paginate ? { pageSize: 25 } : {}), states: [{ id: 'submitted', label: 'Submitted' }] }
    ]
  });
  const write = (i, data) => writeFile(join(drafts, 'desk-' + i + '.json'), JSON.stringify(data));
  for (let i = 0; i < config.apps; i++) await write(i, blueprint(i));
  for (let i = 0; i < config.history; i++) {
    await write(0, { ...blueprint(0), title: 'Operations Desk release ' + i });
    await publishRelease({ drafts, directory, registry });
  }
  storage.save('workflow', 'desk-0', 'requests', Array.from({ length: config.rows }, (_, i) => ({
    id: 'sample-' + i, text: 'Synthetic request #' + i, state: 'submitted'
  })));
  return { directory, registry, storage };
}

async function measure(environment, config, cache) {
  const getDefinitions = releaseDefinitions({ ...environment, cache });
  const server = createAppServer({ ...environment, getDefinitions, workflow: { pollMs: 60_000 } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + '/desk-0';
  const read = async () => {
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    assert.equal(response.status, 200);
    const body = await response.text();
    assert.ok(body.includes('Synthetic request #' + (config.rows - 1)));
    if (paginate) assert.doesNotMatch(body, /Synthetic request #0<\/strong>/);
    return Buffer.byteLength(body);
  };
  try {
    for (let i = 0; i < 3; i++) await read();
    const samples = [];
    const start = performance.now();
    let bytes;
    for (let batch = 0; batch < 10; batch++) {
      await Promise.all(Array.from({ length: config.concurrency }, async () => {
        const before = performance.now();
        bytes = await read();
        samples.push(performance.now() - before);
      }));
    }
    const elapsed = performance.now() - start;
    samples.sort((a, b) => a - b);
    const p = rank => samples[Math.ceil(samples.length * rank) - 1].toFixed(1);
    console.log(JSON.stringify({ ...config, cache, paginate, requests: samples.length, bytes,
      p50Ms: Number(p(0.5)), p95Ms: Number(p(0.95)), requestsPerSecond: Number((1000 * samples.length / elapsed).toFixed(1)) }));
  } finally {
    await new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    });
  }
}

console.log('Managed runtime HTTP benchmark | ' + process.version + ' | ' + process.platform + '/' + process.arch);
for (const [index, config] of cases.entries()) {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-benchmark-'));
  try {
    const environment = await fixture(root, config);
    for (const cache of index % 2 ? [true, false] : [false, true]) await measure(environment, config, cache);
  } finally { await rm(root, { recursive: true, force: true }); }
}
