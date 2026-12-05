import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { loadApps } from '../src/definition.mjs';

test('definition loader distinguishes structural errors, invalid references, and duplicate IDs', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sintheto-contract-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const template = JSON.parse(await readFile('apps/requests.json', 'utf8'));
  const put = (name, contents) => writeFile(join(directory, name + '.json'), JSON.stringify(contents));
  const app = (id, blocks = template.blocks) => ({ ...template, id, blocks });
  const workflow = structuredClone(template.blocks.find(block => block.type === 'workflow'));
  const invalid = structuredClone(workflow);
  invalid.states[0].next = ['missing'];
  await Promise.all([
    writeFile(join(directory, 'malformed.json'), '{'),
    put('unknown', app('unknown', [{ type: 'not-registered' }])),
    put('invalid-target', app('invalid-target', [invalid])),
    put('duplicate-block', app('duplicate-block', [workflow, workflow])),
    put('duplicate-one', app('same')),
    put('duplicate-two', app('same')),
    put('valid', app('valid'))
  ]);
  const { apps, errors } = await loadApps(directory, createBuiltinRegistry());
  assert.deepEqual([...apps.keys()], ['valid']);
  const output = errors.join('\n');
  assert.match(output, /malformed\.json:/);
  assert.match(output, /unknown\.json: .*unsupported block type/);
  assert.match(output, /invalid-target\.json: .*unknown target state/);
  assert.match(output, /duplicate-block\.json: .*duplicate action block id/);
  assert.match(output, /Duplicate app id: same/);
});
