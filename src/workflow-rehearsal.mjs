import { isDeepStrictEqual } from 'node:util';
import { appPages, walkBlocks } from './application.mjs';
import { workflowComparisonLabels } from './workflow-rules.mjs';

const caseLimit = 12;
function rules(app, registry) {
  const result = new Map();
  for (const [index, page] of appPages(app).entries()) {
    const root = app.pages ? 'pages[' + index + '].blocks' : 'blocks';
    for (const { block, capability, at } of walkBlocks(page.blocks, registry, root)) {
      if (block.type === 'workflow') result.set(block.id, { block, capability, at });
    }
  }
  return result;
}
const branch = rule => rule?.type === 'if' && rule.then?.length === 1 && rule.then[0].type === 'set-state' &&
  rule.else?.length === 1 && rule.else[0].type === 'set-state' &&
  ['gte', 'gt', 'lte', 'lt', 'eq'].includes(rule.when.op);

// Generate reviewable examples only for simple changed numeric intake branches.
export function planWorkflowRehearsal(previous, candidate, registry) {
  const cases = [];
  if (!previous) return { cases, note: 'Compare with an existing blueprint to test changed intake rules.' };
  if (previous.access || candidate.access) return { cases, note: 'Protected workflows need an authorized role. Use Studio’s role rehearsal instead.' };
  const baseline = rules(previous, registry);
  let omitted = 0;
  for (const { block } of rules(candidate, registry).values()) {
    const original = baseline.get(block.id)?.block;
    if (block.access || block.referenceFields?.some(field => field.required)) continue;
    for (const [index, rule] of (block.events?.created ?? []).entries()) {
      const before = original?.events?.created?.[index];
      if (!branch(rule) || !branch(before) || before.when.field !== rule.when.field || isDeepStrictEqual(before, rule)) continue;
      const { value, field, op } = rule.when;
      const neighbor = value + (op === 'gte' || op === 'lt' || op === 'eq' ? -1 : 1);
      if (!Number.isFinite(neighbor) || neighbor === value) continue;
      const thresholdMatches = ['gte', 'lte', 'eq'].includes(op);
      const neighborMatches = ['gt', 'lt'].includes(op);
      const fieldLabel = block.numberFields.find(item => item.id === field).label;
      const labels = new Map(block.states.map(state => [state.id, state.label]));
      for (const [amount, matches] of [[Math.min(value, neighbor), neighbor < value ? neighborMatches : thresholdMatches],
        [Math.max(value, neighbor), neighbor < value ? thresholdMatches : neighborMatches]]) {
        const expected = (matches ? rule.then : rule.else)[0].state;
        if (cases.length >= caseLimit) { omitted++; continue; }
        cases.push({ workflow: block.id, heading: block.heading, field, fieldLabel, amount, expected,
          expectedLabel: labels.get(expected), rule: fieldLabel + ' ' + workflowComparisonLabels[op] + ' ' + value });
      }
    }
  }
  const note = cases.length ? (omitted ? 'Showing the first 12 suggested cases.' : '') :
    'No supported numeric intake rule changed. Use the app preview for other rules and relationships.';
  return { cases, note };
}

export function runWorkflowRehearsal(candidate, registry, cases) {
  const workflows = rules(candidate, registry);
  return cases.map(test => {
    const { block, capability, at } = workflows.get(test.workflow);
    // Give each case a fresh collection. No storage, session, timers or live effect hooks are passed.
    let rows = [];
    const data = new URLSearchParams({ text: 'Fictional rule rehearsal' });
    for (const field of block.numberFields ?? []) data.set(field.id, String(field.id === test.field ? test.amount : 1));
    for (const field of block.textFields ?? []) {
      if (field.required) data.set(field.id, field.choices?.[0] ?? 'Fictional preview value');
    }
    const trace = [];
    const outcome = capability.action(block, { segments: [], data, readEntity: () => [],
      readRecords: () => rows, saveRecords: records => { rows = records; }, now: () => 0, ruleTrace: trace });
    const actual = rows[0]?.state;
    return {
      matched: actual === test.expected && !outcome?.status,
      trace: trace.map(({ location, ...entry }) => ({ ...entry, path: at + '.' + location })),
      actual: outcome?.status ? 'Rejected: ' + outcome.message :
        block.states.find(state => state.id === actual)?.label ?? 'No record was created'
    };
  });
}
