import { readFile, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appPages, walkBlocks } from './application.mjs';
import { createBuiltinRegistry } from './capabilities/builtins.mjs';
import { formatCurrency, sumCurrency } from './data-semantics.mjs';
import { entries, sampleRemixStarter, showcaseStarters, starterInfo } from './starter-entries.mjs';

export { sampleRemixStarter, showcaseStarters, starterInfo };

const readJson = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
const starterFiles = entries.map(entry => fileURLToPath(new URL(entry.file, import.meta.url)));
let defaultRegistry;
const getRegistry = () => (defaultRegistry ??= createBuiltinRegistry());

function starterCapabilities(definition, registry = getRegistry()) {
  const types = new Set();
  for (const page of appPages(definition)) {
    for (const { block } of walkBlocks(page.blocks, registry)) types.add(block.type);
  }
  return [...types].sort();
}

export function blankStarterFixtures(definition, registry = getRegistry()) {
  const fixtures = (definition.entities ?? []).map(entity => ({ scope: 'entity', collection: entity.id, rows: [] }));
  for (const page of appPages(definition)) {
    for (const { block } of walkBlocks(page.blocks, registry)) {
      if (block.type === 'workflow') fixtures.push({ scope: 'workflow', collection: block.id, rows: [] });
    }
  }
  return fixtures;
}

export async function isShippedStarterFile(filePath) {
  try {
    const resolved = await realpath(resolve(filePath));
    const shipped = await Promise.all(starterFiles.map(path => realpath(path).catch(() => null)));
    return shipped.includes(resolved);
  } catch {
    return false;
  }
}

export async function starterAppIds() {
  const definitions = await Promise.all(entries.map(entry => readJson(entry.file)));
  return definitions.map(definition => definition.id);
}

export async function loadStarterBlueprint(id) {
  const entry = entries.find(template => template.id === id);
  return entry ? readJson(entry.file) : null;
}

function formatManifest(entry, definition, registry) {
  const pages = appPages(definition).filter(page => !page.recordSource).map(page => page.title);
  return Object.freeze({
    id: entry.id,
    appId: definition.id,
    name: entry.name,
    title: definition.title,
    kind: entry.kind,
    version: entry.version,
    showcase: entry.showcase,
    audience: entry.audience,
    job: entry.job,
    detail: entry.detail,
    capabilities: Object.freeze(starterCapabilities(definition, registry)),
    connectors: Object.freeze([...entry.connectors]),
    setupFields: Object.freeze([...entry.setupFields]),
    fixturePresets: Object.freeze([...entry.fixturePresets]),
    resetBehavior: entry.resetBehavior,
    upgradeNotes: Object.freeze(entry.upgradeNotes.map(note => Object.freeze({ ...note }))),
    pages: Object.freeze(pages)
  });
}

export async function loadStarterManifest(id, registry = getRegistry()) {
  const entry = entries.find(template => template.id === id);
  if (!entry) return null;
  const definition = await readJson(entry.file);
  return formatManifest(entry, definition, registry);
}

export function loadStarterCatalog(registry = getRegistry()) {
  return Promise.all(entries.map(async entry => formatManifest(entry, await readJson(entry.file), registry)));
}

export function loadStarterCards() {
  return Promise.all(entries.map(async entry => {
    const definition = await readJson(entry.file);
    const pages = appPages(definition).filter(page => !page.recordSource);
    const home = pages.find(page => page.id === 'home');
    const lead = home?.blocks.find(block => ['operations-overview', 'content-page', 'workflow'].includes(block.type));
    let miniMetrics = [];
    if (lead?.type === 'operations-overview' && Array.isArray(lead.metrics) && entry.fixtures) {
      const sample = await readJson(entry.fixtures);
      const fixtures = entry.id === 'purchase-approvals' ? [{ scope: 'workflow', collection: 'spend', rows: sample }] : sample;
      const scope = lead.source ? 'workflow' : 'entity';
      const collection = lead.source ?? lead.entitySource;
      const rows = fixtures.find(item => item.scope === scope && item.collection === collection)?.rows ?? [];
      miniMetrics = lead.metrics.slice(0, 3).map(metric => {
        const relevant = metric.states ? rows.filter(row => metric.states.includes(row.state))
          : metric.where ? rows.filter(row => Object.hasOwn(row.values ?? {}, metric.where.field) === (metric.where.presence === 'present')) : rows;
        const raw = metric.sum
          ? (metric.currency ? sumCurrency(relevant.map(row => row.values?.[metric.sum]), metric.currency)
            : relevant.reduce((sum, row) => sum + (Number.isFinite(row.values?.[metric.sum]) ? row.values[metric.sum] : 0), 0))
          : relevant.length;
        const value = metric.currency ? formatCurrency(raw, metric.currency, 'en').replace(/\.00$/, '') : String(raw);
        return { label: metric.label, value };
      });
    } else if (lead?.type === 'content-page' && Array.isArray(lead.sections)) {
      miniMetrics = [
        { label: 'Pages', value: String(pages.length) },
        { label: 'Sections', value: String(lead.sections.length) },
        { label: 'Entities', value: String(definition.entities?.length ?? 0) }
      ];
    } else {
      miniMetrics = [
        { label: 'Pages', value: String(pages.length) },
        { label: 'Setup', value: String(entry.setupFields?.length ?? 0) }
      ];
    }
    return {
      id: entry.id,
      appId: definition.id,
      name: entry.name,
      kind: entry.kind,
      version: entry.version,
      showcase: entry.showcase,
      audience: entry.audience,
      job: entry.job,
      detail: entry.detail,
      fixturePresets: entry.fixturePresets,
      title: lead?.heading ?? definition.title,
      pages: pages.slice(0, 3).map(page => page.title),
      miniMetrics
    };
  }));
}

export async function loadStarter(id, now = Date.now(), { preset = 'sample' } = {}) {
  if (!['sample', 'blank'].includes(preset)) throw new Error('Starter preset must be sample or blank.');
  const match = entries.find(entry => entry.id === id);
  if (!match) return null;
  const definition = await readJson(match.file);
  if (preset === 'blank') return { definition, fixtures: blankStarterFixtures(definition) };
  const sample = match.fixtures ? await readJson(match.fixtures) : [];
  const fixtures = id === 'purchase-approvals' ? [{ scope: 'workflow', collection: 'spend', rows: sample }] : sample;
  // The fictional relative deadlines start when the starter opens. Real records never use this fixture field.
  const dated = fixtures.map(fixture => fixture.scope !== 'workflow' ? fixture : {
    ...fixture,
    rows: fixture.rows.map(({ dueInHours, ...row }) =>
      Number.isInteger(dueInHours) ? { ...row, dueAt: now + dueInHours * 60 * 60 * 1000 } : row)
  });
  return { definition, fixtures: dated };
}
