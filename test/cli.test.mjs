import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const run = (...args) => spawnSync(process.execPath, ['src/cli.mjs', ...args], { encoding: 'utf8' });
test('CLI validation succeeds for the samples and exits nonzero for bad or empty definitions', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sintheto-cli-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const valid = run('validate', './apps');
  assert.equal(valid.status, 0, valid.stderr);
  assert.match(valid.stdout, /Validated 10 app definitions/);
  assert.notEqual(run('validate', directory).status, 0);
  await writeFile(join(directory, 'invalid.json'), '{');
  const invalid = run('validate', directory);
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /invalid\.json/);
});
