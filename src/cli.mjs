#!/usr/bin/env node
import { resolve } from 'node:path';
import { stat } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createAppServer } from './server.mjs';

const usage = 'Usage: sintheto serve [apps-directory] [--port 3000] [--data-dir ./.sintheto]';
async function run() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { port: { type: 'string' }, 'data-dir': { type: 'string' }, help: { type: 'boolean', short: 'h' } }
  });
  if (values.help) { console.log(usage); return; }
  if (positionals[0] !== 'serve' || positionals.length > 2) throw new Error(usage);
  const directory = resolve(positionals[1] ?? './apps');
  const dataDirectory = resolve(values['data-dir'] ?? './.sintheto');
  const rawPort = values.port ?? '3000';
  if (!/^\d+$/.test(rawPort) || Number(rawPort) > 65535) throw new Error('Choose a port from 0 to 65535.');
  if (!(await stat(directory).catch(() => null))?.isDirectory()) throw new Error('Apps directory not found: ' + directory);
  const server = createAppServer({ directory, dataDirectory });
  server.once('error', error => { console.error('Sintheto:', error.message); process.exitCode = 1; });
  server.listen(Number(rawPort), '127.0.0.1', () => {
    console.log('Sintheto is running at http://127.0.0.1:' + server.address().port);
  });
}
run().catch(error => { console.error('Sintheto:', error.message); process.exitCode = 1; });
