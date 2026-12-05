import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { createAppServer, createBuiltinRegistry, createFileStorage, releaseDefinitions } from '@pallattu/sintheto';
import { publishRelease } from '../src/releases.mjs';

const scenarios = [
  { apps: 10, startingRows: 100, concurrency: 4 },
  { apps: 25, startingRows: 300, concurrency: 8 },
  { apps: 50, startingRows: 600, concurrency: 16 }
];
const batches = 20;
const elapsed = samples => {
  const ordered = samples.slice().sort((a, b) => a - b);
  return Number(ordered[Math.ceil(ordered.length * 0.95) - 1].toFixed(1));
};

async function run({ apps, startingRows, concurrency }) {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-mixed-'));
  let server;
  try {
    const drafts = join(root, 'drafts');
    const directory = join(root, 'releases');
    const records = join(root, 'records');
    await mkdir(drafts);
    const registry = createBuiltinRegistry();
    const storage = createFileStorage(records);
    const queue = { type: 'workflow', id: 'requests', heading: 'Requests', fieldLabel: 'Request',
      initial: 'new', pageSize: 25, states: [{ id: 'new', label: 'New' }] };
    for (let i = 0; i < apps; i++) {
      const id = 'desk-' + i;
      const blocks = i < apps - 1 ? [queue] : [{ ...queue, initial: 'waiting', states: [
        { id: 'waiting', label: 'Waiting', next: ['done'] }, { id: 'done', label: 'Done' }
      ], durable: { timers: [{ state: 'waiting', delayMs: 100, next: 'done' }],
        onEnter: [{ state: 'done', action: 'write-receipt', message: 'Synthetic benchmark receipt' }] } }];
      await writeFile(join(drafts, id + '.json'), JSON.stringify({ version: 1, id, title: 'Benchmark desk ' + i, blocks }));
    }
    await publishRelease({ drafts, directory, registry });
    storage.save('workflow', 'desk-0', 'requests', Array.from({ length: startingRows }, (_, i) => ({
      id: 'row-' + i, text: 'Seed request #' + i, state: 'new'
    })));
    let receiptsDuringTraffic = 0;
    let receipts = 0;
    let measuring = false;
    server = createAppServer({ registry, storage, getDefinitions: releaseDefinitions({ directory, registry }),
      workflow: { pollMs: 25, deliverReceipt(receipt, persist) {
        persist();
        receipts++;
        if (measuring) receiptsDuringTraffic++;
      } } });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    let sequence = 0;
    const samples = { read: [], write: [], timer: [] };
    const request = async kind => {
      const path = kind === 'read' ? '/desk-0' : (kind === 'write' ? '/desk-0' : '/desk-' + (apps - 1)) + '/requests';
      const start = performance.now();
      const result = await fetch(origin + path, {
        signal: AbortSignal.timeout(10_000),
        ...(kind === 'read' ? {} : { method: 'POST', redirect: 'manual', headers: { origin },
          body: new URLSearchParams({ text: 'Synthetic submission ' + sequence++ }) })
      });
      const body = await result.text();
      assert.equal(result.status, kind === 'read' ? 200 : 303);
      if (kind === 'read') assert.match(body, /Benchmark desk 0/);
      if (measuring) samples[kind].push(performance.now() - start);
    };
    await request('read');
    measuring = true;
    const started = performance.now();
    for (let i = 0; i < batches; i++) {
      await Promise.all(Array.from({ length: concurrency }, (_, j) => request(['timer', 'read', 'write', 'read'][j % 4])));
    }
    const duration = performance.now() - started;
    measuring = false;
    const expected = samples.timer.length;
    for (let wait = 0; receipts < expected && wait < 300; wait++) await delay(10);
    assert.equal(receipts, expected, 'all timers should produce a receipt');
    assert.equal((await readdir(join(records, 'receipts'))).length, expected);
    assert.equal(storage.read('workflow', 'desk-0', 'requests').length, startingRows + samples.write.length);
    const settled = storage.read('workflow', 'desk-' + (apps - 1), 'requests');
    assert.equal(settled.filter(row => row.state === 'done').length, expected);
    assert.equal(settled.length, expected);
    return { apps, startingRows, concurrency, requests: batches * concurrency,
      readP95Ms: elapsed(samples.read), writeP95Ms: elapsed(samples.write), timerSubmitP95Ms: elapsed(samples.timer),
      requestsPerSec: Number((batches * concurrency / (duration / 1000)).toFixed(1)), receipts, receiptsDuringTraffic };
  } finally {
    if (server?.listening) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    await rm(root, { recursive: true, force: true });
  }
}
console.log('Mixed runtime HTTP benchmark | ' + process.version + ' | ' + process.platform + '/' + process.arch);
for (const scenario of scenarios) console.log(JSON.stringify(await run(scenario)));
