import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const repo = fileURLToPath(new URL('..', import.meta.url));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function command(cwd, executable, args) {
  const result = spawnSync(executable, args, { cwd, encoding: 'utf8', shell: process.platform === 'win32' && executable === npm });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  return result.stdout;
}

async function launch(t, cwd, ...args) {
  const child = spawn(process.execPath, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const ended = once(child, 'exit'); child.kill(); await ended;
    }
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Installed server did not start')), 5000);
    let output = '';
    child.stdout.on('data', chunk => {
      output += chunk;
      const found = /http:\/\/127\.0\.0\.1:\d+/.exec(output);
      if (found) { clearTimeout(timer); resolve(found[0]); }
    });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('Installed server exited: ' + code)); });
    child.once('error', error => { clearTimeout(timer); reject(error); });
  });
}

async function verifyApps(base) {
  const get = async path => {
    const response = await fetch(base + path);
    assert.equal(response.status, 200);
    return response.text();
  };
  const index = await get('/');
  assert.match(index, /Equipment Requests/);
  assert.match(index, /Community Directory/);
  assert.match(await get('/requests'), /Equipment Requests/);
  assert.match(await get('/directory'), /Community Directory/);
}

test('one offline tarball installation serves two apps from the CLI and public embedding API', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sintheto-install-'));
  const host = join(root, 'host');
  const cache = join(root, 'npm-cache');
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(host);
  await writeFile(join(host, 'package.json'), '{"name":"local-sintheto-host","private":true,"type":"module"}');
  const output = command(repo, npm, ['--cache', cache, 'pack', '--ignore-scripts', '--json', '--pack-destination', root]);
  const [packed] = JSON.parse(output);
  command(host, npm, ['--cache', cache, 'install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', join(root, packed.filename)]);
  const installed = join(host, 'node_modules', '@pallattu', 'sintheto');
  const manifest = JSON.parse(await readFile(join(installed, 'package.json'), 'utf8'));
  assert.equal(manifest.private, true);
  assert.ok(!manifest.dependencies || !Object.keys(manifest.dependencies).length);
  const blueprints = join(host, 'blueprints');
  await mkdir(blueprints);
  for (const app of ['requests.json', 'directory.json']) await copyFile(join(installed, 'apps', app), join(blueprints, app));
  assert.match(command(host, npm, ['--cache', cache, 'exec', '--offline', '--', 'sintheto', 'validate', './blueprints']), /Validated 2 app definitions/);
  await verifyApps(await launch(t, host, join(installed, manifest.bin.sintheto), 'serve', './blueprints', '--data-dir', './cli-records', '--port', '0'));
  await writeFile(join(host, 'host.mjs'), `
    import { createAppServer, createBuiltinRegistry, validateBlueprint } from '@pallattu/sintheto';
    const registry = createBuiltinRegistry();
    validateBlueprint({ id: 'smoke', title: 'Smoke', version: 1, blocks: [
      { type: 'text', heading: 'Smoke', body: 'Installed API works.' }
    ] }, registry);
    const server = createAppServer({ directory: './blueprints', dataDirectory: './embed-records', registry });
    server.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port));
  `);
  await verifyApps(await launch(t, host, 'host.mjs'));
  assert.deepEqual((await readdir(blueprints)).sort(), ['directory.json', 'requests.json']);
});
