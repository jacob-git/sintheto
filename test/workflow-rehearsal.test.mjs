import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { validate } from '../src/definition.mjs';
import { planWorkflowRehearsal, runWorkflowRehearsal } from '../src/workflow-rehearsal.mjs';

const registry = createBuiltinRegistry();
const workflow = app => app.pages.find(page => page.id === 'requests').blocks.find(block => block.type === 'workflow');
test('rehearsal exposes differences between a suggested branch and whole-workflow outcomes', async () => {
  const base = validate(JSON.parse(await readFile('apps/northline.json', 'utf8')), registry);
  const candidate = structuredClone(base);
  const rules = workflow(candidate).events.created;
  rules[1].when.value = 9999;
  rules[1].message = "Enter no more than 9,999 in this test."; 
  rules[2].when.value = 10000;
  validate(candidate, registry);
  const { cases } = planWorkflowRehearsal(base, candidate, registry);
  assert.deepEqual(cases.map(item => [item.amount, item.expectedLabel]), [[9999, 'Standard review'], [10000, 'Escalated review']]);
  const snapshot = structuredClone(candidate);
  const results = runWorkflowRehearsal(candidate, registry, cases);
  assert.deepEqual(results.map(({ trace, ...outcome }) => outcome), [
    { matched: true, actual: 'Standard review' },
    { matched: false, actual: 'Rejected: Enter no more than 9,999 in this test.' }
  ]);
  assert.equal(results[0].trace.at(-1).state, 'standard-review');
  assert.equal(results[1].trace.at(-1).path, 'pages[2].blocks[1].events.created[1].when');
  assert.equal(results[1].trace.at(-1).matched, false);
  assert.equal(results[1].trace.at(-1).value, 10000);
  assert.deepEqual(candidate, snapshot);
  assert.equal(planWorkflowRehearsal(base, base, registry).cases.length, 0);
  assert.match(planWorkflowRehearsal(undefined, candidate, registry).note, /existing blueprint/);
});
