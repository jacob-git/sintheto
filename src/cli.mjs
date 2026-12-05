#!/usr/bin/env node
import { resolve } from 'node:path';
import { stat } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createAppServer } from './server.mjs';
import { loadApps } from './definition.mjs';
import { createBuiltinRegistry } from './capabilities/builtins.mjs';

const usage = 'Usage: sintheto serve [apps-directory] [--port 3000] [--data-dir ./.sintheto]\n       sintheto validate [apps-directory]';
async function run() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { port: { type: 'string' }, 'data-dir': { type: 'string' }, help: { type: 'boolean', short: 'h' } }
  });
  if (values.help) { console.log(usage); return; }
  const [command, input] = positionals;
  if (!['serve', 'validate'].includes(command) || positionals.length > 2) throw new Error(usage);
  const directory = resolve(input ?? './apps');
  if (!(await stat(directory).catch(() => null))?.isDirectory()) throw new Error('Apps directory not found: ' + directory);
  if (command === 'validate') {
    if (values.port !== undefined || values['data-dir'] !== undefined) throw new Error(usage);
    const { apps, errors } = await loadApps(directory, createBuiltinRegistry());
    if (errors.length) {
      for (const error of errors) console.error(error);
      process.exitCode = 1;
    } else if (!apps.size) {
      throw new Error('No JSON app definitions found in ' + directory);
    } else {
      console.log('Validated ' + apps.size + ' app definition' + (apps.size === 1 ? '' : 's') + '.');
    }
    return;
  }
  const dataDirectory = resolve(values['data-dir'] ?? './.sintheto');
  const rawPort = values.port ?? '3000';
  if (!/^\d+$/.test(rawPort) || Number(rawPort) > 65535) throw new Error('Choose a port from 0 to 65535.');
  const server = createAppServer({ directory, dataDirectory });
  server.once('error', error => { console.error('Sintheto:', error.message); process.exitCode = 1; });
  server.listen(Number(rawPort), '127.0.0.1', () => {
    console.log('Sintheto is running at http://127.0.0.1:' + server.address().port);
  });
}
run().catch(error => { console.error('Sintheto:', error.message); process.exitCode = 1; });
