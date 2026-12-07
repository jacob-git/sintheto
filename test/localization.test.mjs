import assert from 'node:assert/strict';
import test from 'node:test';
import { localize } from '../src/localization.mjs';

test('runtime message IDs survive copy edits without replacing authored labels or saved values', () => {
  const app = { translations: { es: {
    'queue.search': 'Buscar solicitudes',
    'Search requests': 'Texto anterior',
    Department: 'Departamento',
    'workflow.fieldRequired': 'El campo «{field}» es obligatorio.',
    'queue.pageOf': 'De {total}, página {page}'
  } } };
  const { t, lang } = localize(app, 'es-MX, en;q=0.8');
  assert.equal(lang, 'es');
  assert.equal(t('Find requests', 'queue.search'), 'Buscar solicitudes');
  assert.equal(t('Search requests'), 'Texto anterior');
  assert.equal(t('Department'), 'Departamento');
  assert.equal(t('{field} is required.', 'workflow.fieldRequired', { field: t('Department') }), 'El campo «Departamento» es obligatorio.');
  assert.equal(t('Page {page} of {total}', 'queue.pageOf', { page: '1', total: '2' }), 'De 2, página 1');
  assert.equal(t('Page {page} of {total}', 'queue.pageOf', { page: '{total}', total: 2 }), 'De 2, página {total}');
  assert.equal(localize(app, 'fr, en;q=0.9, es;q=0.1').t('{field} is required.', 'workflow.fieldRequired', { field: 'Department' }),
    'Department is required.');
  assert.equal(localize(app, 'de').t('Find requests', 'queue.search'), 'Find requests');
  assert.equal(localize(app, 'es;q=0').t('Search requests', 'queue.search'), 'Search requests');
});

test('localized display changes numeric and timestamp text, not the underlying number or date', () => {
  const app = { translations: { es: {} } };
  const english = localize(app, 'en-US');
  const spanish = localize(app, 'es-ES');
  const stamp = Date.UTC(2026, 11, 7, 19, 35);
  assert.equal(english.number(25000.75), '25,000.75');
  assert.equal(spanish.number(25000.75), '25.000,75');
  assert.match(english.dateLabel(stamp), /Dec.*2026.*UTC/);
  assert.match(spanish.dateLabel(stamp), /dic.*2026.*UTC/);
});
