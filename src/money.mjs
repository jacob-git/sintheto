// Exact fixed-scale amounts. JSON stores decimal strings; arithmetic uses
// integer minor units and never passes through a floating-point number.
export const moneyInputLimit = 32;
export const validMoneyField = field => typeof field.currency === 'string' && field.currency.length === 3 && /^[A-Z]{3}$/.test(field.currency) &&
  Number.isInteger(field.scale) && field.scale >= 0 && field.scale <= 4;

export function moneyMinorUnits(value, field) {
  if (!validMoneyField(field) || typeof value !== 'string' || value.length > moneyInputLimit) return null;
  const match = /^(-?)(\d{1,18})(?:\.(\d+))?$/.exec(value);
  if (!match || match[0] !== value || (match[3]?.length ?? 0) > field.scale) return null;
  const units = BigInt(match[2] + (match[3] ?? '').padEnd(field.scale, '0'));
  return match[1] ? -units : units;
}

export function formatMinorUnits(units, scale) {
  const sign = units < 0n ? '-' : '';
  const digits = (units < 0n ? -units : units).toString().padStart(scale + 1, '0');
  return sign + (scale === 0 ? digits : digits.slice(0, -scale) + '.' + digits.slice(-scale));
}

export function parseMoneyInput(value, field) {
  const units = moneyMinorUnits(value, field);
  return units === null ? null : formatMinorUnits(units, field.scale);
}

export const isCanonicalMoney = (value, field) => typeof value === 'string' && parseMoneyInput(value, field) === value;

export function totalMoneyRows(rows, field) {
  let sum = 0n, count = 0;
  for (const row of rows) {
    if (!Object.hasOwn(row.values, field.id)) continue;
    const value = row.values[field.id];
    const units = moneyMinorUnits(value, field);
    if (units === null || formatMinorUnits(units, field.scale) !== value) return { status: 'invalid' };
    sum += units;
    count++;
  }
  return count ? { status: 'ok', value: formatMinorUnits(sum, field.scale), count } : { status: 'empty' };
}
