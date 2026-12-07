import { numberInputLimit } from './form-limits.mjs';

export const supportedCurrencies = Object.freeze({ USD: 2, EUR: 2, GBP: 2 });
export const currencyCodes = Object.freeze(Object.keys(supportedCurrencies));
export const computedOps = Object.freeze(['add', 'subtract', 'multiply', 'divide', 'concat']);

export function validTimeZone(zone) {
  if (typeof zone !== 'string' || !zone.trim() || zone !== zone.trim() || zone.length > 100) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export function roundDecimal(value, precision = 2) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const factor = 10 ** precision;
  const scaled = Math.abs(value) * factor;
  // Use half-away-from-zero rounding in minor/scaled units for predictable decimal totals.
  const magnitude = Math.round(scaled + 1e-9) / factor;
  const result = value < 0 ? -magnitude : magnitude;
  return Object.is(result, -0) ? 0 : result;
}

export function parseDecimalValue(raw, { currency, label = 'Value' } = {}) {
  if (typeof raw !== 'string' || raw.length > numberInputLimit) {
    return { error: label + ' must be a finite number.', messageId: 'validation.fieldFiniteNumber', messageParams: { field: label } };
  }
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)) {
    return { error: label + ' must be a number.', messageId: 'validation.fieldNumber', messageParams: { field: label } };
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    return { error: label + ' must be a finite number.', messageId: 'validation.fieldFiniteNumber', messageParams: { field: label } };
  }
  if (!currency) return { value };
  const scale = supportedCurrencies[currency];
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw) || (raw.includes('.') && raw.split('.')[1].length > scale)) {
    return {
      error: label + ' must use at most ' + scale + ' decimal places for ' + currency + '.',
      messageId: 'validation.currencyScale',
      messageParams: { field: label, scale, currency }
    };
  }
  if (Math.abs(value) > 1e13) {
    return { error: label + ' exceeds the supported currency range.', messageId: 'validation.fieldFiniteNumber', messageParams: { field: label } };
  }
  return { value: roundDecimal(value, scale) };
}

export function sumCurrency(values, currency = 'USD') {
  const factor = 10 ** (supportedCurrencies[currency] ?? 2);
  let minor = 0;
  for (const value of values) {
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const rounded = roundDecimal(value, supportedCurrencies[currency] ?? 2);
    minor += Math.round(rounded * factor);
  }
  const total = minor / factor;
  return Object.is(total, -0) ? 0 : total;
}

export function subtractCurrency(left, right, currency = 'USD') {
  const factor = 10 ** (supportedCurrencies[currency] ?? 2);
  const diff = (Math.round(roundDecimal(left, supportedCurrencies[currency] ?? 2) * factor) -
    Math.round(roundDecimal(right, supportedCurrencies[currency] ?? 2) * factor)) / factor;
  return Object.is(diff, -0) ? 0 : diff;
}

export function formatCurrency(value, currency, lang = 'en') {
  return new Intl.NumberFormat(lang, { style: 'currency', currency }).format(value);
}

export function evaluateComputedField(spec, values) {
  const parts = spec.fields.map(id => values?.[id]);
  if (spec.op === 'concat') {
    const present = parts
      .filter(value => value !== undefined && value !== null && String(value) !== '')
      .map(value => String(value));
    return present.length ? present.join(spec.separator ?? ' · ') : undefined;
  }
  if (parts.some(value => typeof value !== 'number' || !Number.isFinite(value))) return undefined;
  const scale = spec.currency ? supportedCurrencies[spec.currency] : (spec.precision ?? 10);
  if (spec.op === 'add') {
    return spec.currency ? sumCurrency(parts, spec.currency) : roundDecimal(parts.reduce((a, b) => a + b, 0), scale);
  }
  if (spec.op === 'subtract') {
    return spec.currency ? subtractCurrency(parts[0], parts[1], spec.currency) : roundDecimal(parts[0] - parts[1], scale);
  }
  if (spec.op === 'multiply') {
    return roundDecimal(parts.reduce((a, b) => a * b, 1), scale);
  }
  if (spec.op === 'divide') {
    if (parts[1] === 0) return undefined;
    return roundDecimal(parts[0] / parts[1], scale);
  }
  return undefined;
}

export function computeEntityValues(entity, row) {
  const base = row?.values ?? {};
  if (!entity?.computed?.length) return base;
  const merged = { ...base };
  for (const spec of entity.computed) {
    const val = evaluateComputedField(spec, base);
    if (val !== undefined) merged[spec.id] = val;
  }
  return merged;
}
