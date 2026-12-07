import { numberInputLimit } from './form-limits.mjs';

const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

// Form and CSV numbers use the same decimal syntax, regardless of display
// locale. Missing/default rules belong to the caller, not to Number().
export function parseDecimalInput(input) {
  if (typeof input !== 'string' || input.length > numberInputLimit || !decimal.test(input)) return null;
  const value = Number(input);
  if (!Number.isFinite(value)) return null;
  // JSON persistence and CSV already serialize negative zero as zero.
  return value === 0 ? 0 : value;
}
