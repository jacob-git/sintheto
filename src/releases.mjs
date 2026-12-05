import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { appPages, walkBlocks } from './application.mjs';
import { exportCatalog } from './catalog.mjs';
import { loadApps, validate } from './definition.mjs';

const maxBytes = 32 * 1024 * 1024;
const maxReleases = 50;
const digestPattern = /^[0-9a-f]{64}$/;
const canonical = value => {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
};
const fingerprint = value => createHash('sha256').update(canonical(value)).digest('hex');

function runtimePin(registry) {
  const catalog = exportCatalog(registry);
  if (catalog.capabilities.some(capability => !capability.version)) {
    throw new Error('All capabilities must declare a version for managed releases.');
  }
  return {
    version: catalog.runtimeVersion,
    catalog: fingerprint(catalog),
    capabilities: catalog.capabilities.map(({ type, provider, version }) => ({ type, provider, version }))
  };
}

async function openLedger(directory, allowMissing = false) {
  const file = await open(join(directory, 'releases.json'), 'r').catch(error => {
    if (allowMissing && error.code === 'ENOENT') return null;
    if (error.code === 'ENOENT') throw new Error('No release is published in ' + directory);
    throw error;
  });
  if (!file) return { version: 1, active: null, releases: [] };
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > maxBytes) throw new Error('Release history exceeds the size limit.');
    const ledger = JSON.parse(await file.readFile('utf8'));
    if (ledger?.version !== 1 || !Array.isArray(ledger.releases) || ledger.releases.length > maxReleases ||
      !digestPattern.test(ledger.active) || !ledger.releases.some(entry => entry?.id === ledger.active) ||
      new Set(ledger.releases.map(entry => entry?.id)).size !== ledger.releases.length) {
      throw new Error('Invalid release history.');
    }
    for (const entry of ledger.releases) {
      if (!digestPattern.test(entry?.id) || !Array.isArray(entry.definitions) ||
        !entry.definitions.length || !entry.pin || fingerprint({ definitions: entry.definitions, pin: entry.pin }) !== entry.id) {
        throw new Error('Release history failed its fingerprint check.');
      }
    }
    return ledger;
  } finally { await file.close(); }
}

function activeRelease(ledger) { return ledger.releases.find(entry => entry.id === ledger.active); }

function checkedApps(release, pin, registry) {
  if (fingerprint(release.pin) !== fingerprint(pin)) {
    throw new Error('Release capability pin does not match this runtime. Use the original runtime version and pack configuration.');
  }
  const apps = new Map();
  for (const definition of release.definitions) {
    const app = validate(definition, registry);
    if (apps.has(app.id)) throw new Error('Duplicate released app: ' + app.id);
    apps.set(app.id, app);
  }
  return apps;
}

function persistedContract(apps, registry) {
  return [...apps.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([id, app]) => ({
    id, access: app.access ?? null, entities: app.entities ?? [],
    actions: appPages(app).flatMap(page => [...walkBlocks(page.blocks, registry)]
      .filter(({ capability }) => capability.action || capability.tick)
      .map(({ block }) => ({ page: page.id, block })))
      .sort((a, b) => a.block.id.localeCompare(b.block.id))
  }));
}

function assertCompatible(before, after, registry) {
  if (fingerprint(persistedContract(before, registry)) !== fingerprint(persistedContract(after, registry))) {
    throw new Error('This release changes app IDs, access, entities, or actions. Managed rollback requires a compatible data contract.');
  }
}

async function editLedger(directory, change) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const lockPath = join(directory, '.release-lock');
  const lock = await open(lockPath, 'wx', 0o600).catch(error => {
    if (error.code === 'EEXIST') throw new Error('Another release operation is in progress.');
    throw error;
  });
  const temp = join(directory, '.release-' + randomUUID() + '.tmp');
  try {
    const ledger = await openLedger(directory, true);
    if (!await change(ledger)) return ledger.active;
    const body = JSON.stringify(ledger) + '\n';
    if (Buffer.byteLength(body) > maxBytes) throw new Error('Release history exceeds the size limit.');
    const file = await open(temp, 'wx', 0o600);
    try { await file.writeFile(body, 'utf8'); await file.sync(); }
    finally { await file.close(); }
    await rename(temp, join(directory, 'releases.json'));
    return ledger.active;
  } finally {
    try { await unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
    finally {
      try { await lock.close(); }
      finally { await unlink(lockPath); }
    }
  }
}

export async function publishRelease({ drafts, directory, registry }) {
  const pin = runtimePin(registry);
  return editLedger(directory, async ledger => {
    const existing = activeRelease(ledger);
    const { apps, errors } = await loadApps(drafts, registry);
    if (errors.length) throw new Error('Release validation failed: ' + errors.join('; '));
    if (!apps.size) throw new Error('No JSON app definitions found in ' + drafts);
    if (existing) assertCompatible(checkedApps(existing, pin, registry), apps, registry);
    const definitions = [...apps.values()].sort((a, b) => a.id.localeCompare(b.id));
    const id = fingerprint({ definitions, pin });
    if (ledger.active === id) return false;
    if (!ledger.releases.some(entry => entry.id === id)) {
      if (ledger.releases.length === maxReleases) throw new Error('Release history reached its 50-version limit.');
      ledger.releases.push({ id, pin, definitions });
    }
    ledger.active = id;
    return true;
  });
}

export async function rollbackRelease({ id, directory, registry }) {
  if (typeof id !== 'string' || !digestPattern.test(id)) throw new Error('Use the full release ID.');
  const pin = runtimePin(registry);
  return editLedger(directory, ledger => {
    const target = ledger.releases.find(entry => entry.id === id);
    if (!target) throw new Error('Release ID was not found.');
    assertCompatible(checkedApps(activeRelease(ledger), pin, registry), checkedApps(target, pin, registry), registry);
    if (ledger.active === id) return false;
    ledger.active = id;
    return true;
  });
}

export async function releaseStatus(directory) {
  const ledger = await openLedger(directory);
  return {
    active: ledger.active,
    releases: ledger.releases.map(({ id, pin, definitions }) => ({ id, pin, apps: definitions.map(app => app.id) }))
  };
}

export function releaseDefinitions({ directory, registry }) {
  const pin = runtimePin(registry);
  return async () => ({ apps: checkedApps(activeRelease(await openLedger(directory)), pin, registry), errors: [] });
}
