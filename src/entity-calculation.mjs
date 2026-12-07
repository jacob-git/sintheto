import { fail, shape } from './validation.mjs';

const operations = new Map([
  ['add', (a, b) => a + b], ['subtract', (a, b) => a - b],
  ['multiply', (a, b) => a * b], ['divide', (a, b) => a / b]
]);
const finite = value => typeof value === 'number' && Number.isFinite(value);
export const isCalculated = field => !!field && Object.hasOwn(field, 'calculation');

export function validateCalculations(entity, at) {
  const fields = new Map(entity.fields.map(field => [field.id, field]));
  let count = 0;
  for (const [index, field] of entity.fields.entries()) {
    if (!isCalculated(field)) continue;
    const path = at + '.fields[' + index + '].calculation';
    if (++count > 16) fail(path + ': at most 16 calculated fields per entity');
    if (field.type !== 'number' || Object.hasOwn(field, 'required') || Object.hasOwn(field, 'default')) {
      fail(path + ': a calculation requires a number field without required or default');
    }
    const calculation = field.calculation;
    shape(calculation, ['op', 'fields'], path);
    if (!operations.has(calculation.op)) fail(path + '.op: use add, subtract, multiply or divide');
    if (!Array.isArray(calculation.fields) || calculation.fields.length !== 2 ||
        calculation.fields.some(key => fields.get(key)?.type !== 'number' || isCalculated(fields.get(key)))) {
      fail(path + '.fields: use two stored number field IDs from this entity');
    }
  }
}

// A projection for readers only. Stored or submitted values under a
// calculated ID must never substitute for a missing arithmetic result.
export function projectEntityValues(entity) {
  const formulas = entity.fields.filter(isCalculated).map(field => [field.id, field.calculation]);
  if (!formulas.length) return values => values;
  return values => {
    const view = { ...values };
    for (const [key, { op, fields: [left, right] }] of formulas) {
      delete view[key];
      if (!Object.hasOwn(values, left) || !Object.hasOwn(values, right)) continue;
      const a = values[left], b = values[right];
      if (!finite(a) || !finite(b)) continue;
      const result = operations.get(op)(a, b);
      if (finite(result)) view[key] = result === 0 ? 0 : result;
    }
    return view;
  };
}

export function totalCalculatedRows(rows, field) {
  let total = 0, included = 0;
  for (const { values } of rows) {
    if (!Object.hasOwn(values, field.id)) continue;
    included++;
    total += values[field.id];
  }
  return { field, included, excluded: rows.length - included,
    status: !included ? 'empty' : !Number.isFinite(total) ? 'unavailable' : 'ok',
    ...(Number.isFinite(total) && included ? { value: total === 0 ? 0 : total } : {}) };
}
