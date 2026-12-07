import { fail, text } from './validation.mjs';

const localeTag = /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}$/i;
const map = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function validateTranslations(catalogs) {
  if (!map(catalogs) || Object.keys(catalogs).length > 12) fail('app.translations must map up to 12 locales to dictionaries');
  const seen = new Set();
  for (const [locale, strings] of Object.entries(catalogs)) {
    const lower = locale.toLowerCase();
    if (!localeTag.test(locale) || lower === 'en' || seen.has(lower) ||
      !Intl.NumberFormat.supportedLocalesOf([locale]).length) fail('app.translations: invalid or duplicate locale ' + locale);
    seen.add(lower);
    if (!map(strings) || Object.keys(strings).length > 300) fail('app.translations.' + locale + ' must contain up to 300 translations');
    for (const [key, value] of Object.entries(strings)) {
      text(key, 'translation key', 4000);
      text(value, 'translation value', 4000);
    }
  }
}

export function localize(app, header = '') {
  const available = new Map(Object.keys(app.translations ?? {}).map(locale => [locale.toLowerCase(), locale]));
  available.set('en', 'en');
  const preferences = String(header).slice(0, 2048).split(',').slice(0, 24).map(choice => {
    const [tag, q] = choice.trim().split(';').map(part => part.trim());
    const quality = q === undefined ? 1 : /^q=(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/i.test(q) ? Number(q.slice(2)) : 0;
    return { tag: tag.toLowerCase(), quality };
  }).filter(({tag, quality}) => quality > 0 && localeTag.test(tag)).sort((a, b) => b.quality - a.quality);
  let lang = 'en';
  for (const { tag } of preferences) {
    const match = available.get(tag) ?? available.get(tag.split('-')[0]);
    if (match) { lang = match; break; }
  }
  const dictionary = app.translations?.[lang];
  const lookup = key => dictionary && key !== undefined && Object.hasOwn(dictionary, key) ? dictionary[key] : undefined;
  const number = new Intl.NumberFormat(lang, { maximumSignificantDigits: 17 });
  const dates = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
  return {
    lang,
    // Stable runtime IDs win; the English key still works in older blueprints.
    t(value, key, values) {
      const message = lookup(key) ?? lookup(value) ?? value;
      return values ? message.replace(/\{([A-Za-z][A-Za-z0-9]*)\}/g, (placeholder, name) =>
        Object.hasOwn(values, name) ? String(values[name]) : placeholder) : message;
    },
    number: value => number.format(value),
    dateLabel: value => dates.format(value) + ' UTC',
    date: value => lang === 'en' ? new Date(value).toISOString() : dates.format(value) + ' UTC'
  };
}
