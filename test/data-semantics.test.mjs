import assert from 'node:assert/strict';
import test from 'node:test';
import { readEntityForm } from '../src/entities.mjs';
import { planEntityCsv } from '../src/entity-csv.mjs';
import { readWorkflowNumbers, runWorkflowEvent } from '../src/workflow-rules.mjs';

const amount = { id: 'amount', type: 'number', label: 'Amount' };
const entity = { id: 'invoice', fields: [
  { ...amount, default: 9 },
  { id: 'approved', type: 'boolean', label: 'Approved', default: false },
  { id: 'date', type: 'date', label: 'Date' },
  { id: 'time', type: 'time', label: 'Time' }
] };
const rule = { field: 'amount', op: 'eq', value: 0 };
const workflow = { numberFields: [amount], events: {
  created: [{ type: 'if', when: rule, then: [{ type: 'set-state', state: 'zero' }] }]
} };
const values = object => new URLSearchParams(object);
const readEntity = () => [];
const preview = csv => planEntityCsv({ app: { id: 'fixture', entities: [entity] },
  entityId: entity.id, csv, storage: { read: readEntity } });

test('numeric syntax and signed zero agree across entity forms, CSV, and workflow decisions', () => {
  for (const [input, expected] of [['0', 0], ['-0', 0], ['-.5', -.5], ['+12.5e-1', 1.25]]) {
    const { values: parsed } = readEntityForm(entity, values({ amount: input }), readEntity);
    const { values: work } = readWorkflowNumbers(workflow, values({ amount: input }));
    assert.deepEqual(parsed, { amount: expected, approved: false });
    assert.deepEqual(preview('amount\n' + input).accepted, [parsed]);
    assert.deepEqual(work, { amount: expected });
    assert.equal(runWorkflowEvent(workflow, 'created', { state: 'new', values: work }).record.state,
      expected === 0 ? 'zero' : 'new');
  }
  for (const input of ['0x10', '1,000', 'Infinity', 'NaN', '1e309', '1'.repeat(513)]) {
    assert.match(readEntityForm(entity, values({ amount: input }), readEntity).error, /finite number/);
    assert.match(readWorkflowNumbers(workflow, values({ amount: input })).error, /finite number/);
    assert.equal(preview('amount\n"' + input + '"').report.rejected, 1);
  }
  assert.deepEqual(readWorkflowNumbers(workflow, values({ amount: ' ' })).values, {});
  assert.equal(runWorkflowEvent(workflow, 'created', { state: 'new', values: {} }).record.state, 'new');
});

test('CSV and entity forms share defaults and keep valid local dates and times literal', () => {
  const fields = { amount: '', approved: 'false', date: '2024-02-29', time: '02:30' };
  const expected = { amount: 9, approved: false, date: '2024-02-29', time: '02:30' };
  assert.deepEqual(readEntityForm(entity, values(fields), readEntity).values, expected);
  assert.deepEqual(preview('date,time\n2024-02-29,02:30').accepted, [expected]);
  assert.deepEqual(readEntityForm(entity, values({}), readEntity).values, { amount: 9, approved: false });

  for (const [field, input] of [['date', '2025-02-29'], ['date', '2026-04-31'],
    ['date', '2026-03-08T02:30:00Z'], ['time', '24:00'], ['time', '02:30-06:00']]) {
    assert.match(readEntityForm(entity, values({ [field]: input }), readEntity).error, /Invalid value/);
    assert.equal(preview(field + '\n' + input).report.rejected, 1);
  }
});
