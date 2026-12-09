import { randomUUID } from 'node:crypto';
import { mkdir, open, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { userInfo } from 'node:os';
import { appPages, walkBlocks } from './application.mjs';
import { exportCatalog } from './catalog.mjs';
import { loadApps, validate } from './definition.mjs';
import { fingerprint } from './fingerprint.mjs';
import { assessReleaseData } from './release-data.mjs';
import { describeIncompatibility, isSemverCompatible } from './semver.mjs';

const maxBytes = 32 * 1024 * 1024;
const maxReleases = 50;
const maxOperations = 1000;
const digestPattern = /^[0-9a-f]{64}$/;


const reviewPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const localIdentity = () => userInfo();
const operatorValid = value => Number.isSafeInteger(value?.uid) && value.uid >= 0 &&
  typeof value.username === 'string' && value.username.length > 0 && value.username.length <= 128 &&
  !/[\x00-\x1f\x7f]/.test(value.username);
const effectiveOperator = resolve => {
  const actor = resolve();
  if (!operatorValid(actor)) throw new Error('Reviewed releases require a trusted host account with a numeric user ID.');
  return { uid: actor.uid, username: actor.username };
};
const snapshotValid = entry => typeof entry?.id === 'string' && digestPattern.test(entry.id) && Array.isArray(entry.definitions) &&
  entry.definitions.length && entry.pin && fingerprint({ definitions: entry.definitions, pin: entry.pin }) === entry.id;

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

function recordOperation(ledger, type, release, review) {
  const entries = ledger.operations ??= [];
  if (entries.length >= maxOperations) throw new Error('Release audit reached its 1000-operation limit.');
  entries.push({ type, release, previous: ledger.active, operator: review?.approver?.username ?? review?.preparedBy?.username ?? userInfo().username, at: new Date().toISOString(), ...(review ? { review } : {}) });
}

function describeRelease(definition) {
  const summary = { app: definition.id, definition: fingerprint(definition), access: definition.access ?? null,
    entities: (definition.entities ?? []).map(entity => entity.id), workflows: [], connectorReferences: [] };
  const scan = blocks => {
    for (const block of blocks) {
      if (block.type === 'workflow') {
        summary.workflows.push({ id: block.id, access: block.access ?? null, states: block.states.map(state => state.id) });
      }
      if (block.type === 'connector-table') summary.connectorReferences.push(block.connector + '.' + block.operation);
      if (block.type === 'layout') scan(block.blocks);
    }
  };
  for (const page of appPages(definition)) scan(page.blocks);
  return summary;
}

const fileRevision = stat => [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');

async function openLedger(directory, allowMissing = false, snapshot) {
  const file = await open(join(directory, 'releases.json'), 'r').catch(error => {
    if (allowMissing && error.code === 'ENOENT') return null;
    if (error.code === 'ENOENT') throw new Error('No release is published in ' + directory);
    throw error;
  });
  if (!file) return { version: 1, active: null, releases: [] };
  try {
    const stat = await file.stat({ bigint: true });
    if (!stat.isFile() || stat.size > maxBytes) throw new Error('Release history exceeds the size limit.');
    const revision = snapshot && fileRevision(stat);
    if (snapshot && snapshot.revision === revision) return snapshot.definitions;
    const body = await file.readFile();
    const after = await file.stat({ bigint: true });
    if (body.length > maxBytes || stat.size !== after.size || stat.mtimeNs !== after.mtimeNs) {
      throw new Error('Release history changed during the read.');
    }
    const ledger = JSON.parse(body.toString('utf8'));
    if (ledger?.version !== 1 || !Array.isArray(ledger.releases) || ledger.releases.length > maxReleases ||
      !(ledger.reviewRequired === true && ledger.active === null && !ledger.releases.length && ledger.pending ||
        digestPattern.test(ledger.active) && ledger.releases.some(entry => entry?.id === ledger.active)) ||
      new Set(ledger.releases.map(entry => entry?.id)).size !== ledger.releases.length) {
      throw new Error('Invalid release history.');
    }
    if (ledger.operations !== undefined && (!Array.isArray(ledger.operations) || ledger.operations.length > maxOperations)) {
      throw new Error('Invalid release operation history.');
    }
    if (!ledger.releases.every(snapshotValid)) throw new Error('Release history failed its fingerprint check.');
    if (ledger.recordStore !== undefined && (!ledger.dataCheckRequired || typeof ledger.recordStore !== 'string' ||
      !digestPattern.test(ledger.recordStore))) throw new Error('Invalid release record store binding.');
    if (ledger.dataCheckRequired !== undefined && ledger.dataCheckRequired !== true) throw new Error('Invalid release data check policy.');
    if (ledger.reviewRequired !== undefined && ledger.reviewRequired !== true) throw new Error('Invalid release review policy.');
    if (ledger.pending !== undefined) {
      const review = ledger.pending;
      if (!ledger.reviewRequired || !reviewPattern.test(review?.id) || !snapshotValid(review.target) ||
          review.previous !== ledger.active || !operatorValid(review.preparedBy) ||
          typeof review.preparedAt !== 'string' || !Number.isFinite(Date.parse(review.preparedAt)) ||
          !['publish', 'rollback'].includes(review.type) ||
          (review.type === 'rollback' && !ledger.releases.some(entry => entry.id === review.target.id))) {
        throw new Error('Invalid pending release review.');
      }
    }
    if (!snapshot) return ledger;
    const definitions = snapshot.build(ledger);
    snapshot.revision = revision;
    snapshot.definitions = definitions;
    return definitions;
  } finally { await file.close(); }
}

function activeRelease(ledger) { return ledger.releases.find(entry => entry.id === ledger.active); }

export function evaluateReleasePin(releasePin, currentPin, { strictPin = false } = {}) {
  if (!releasePin || typeof releasePin !== 'object' || !currentPin || typeof currentPin !== 'object') {
    return {
      compatible: false,
      exactMatch: false,
      mode: strictPin ? 'strict' : 'semver',
      pinnedRuntime: releasePin?.version ?? null,
      currentRuntime: currentPin?.version ?? null,
      issues: [{
        code: 'invalid-pin',
        target: 'runtime',
        pinned: releasePin?.version ?? null,
        current: currentPin?.version ?? null,
        message: 'Release or runtime capability pin is missing.'
      }]
    };
  }
  if (fingerprint(releasePin) === fingerprint(currentPin)) {
    return {
      compatible: true,
      exactMatch: true,
      mode: strictPin ? 'strict' : 'semver',
      pinnedRuntime: releasePin.version,
      currentRuntime: currentPin.version,
      issues: []
    };
  }
  if (strictPin) {
    return {
      compatible: false,
      exactMatch: false,
      mode: 'strict',
      pinnedRuntime: releasePin.version,
      currentRuntime: currentPin.version,
      issues: [{
        code: 'strict-pin-mismatch',
        target: 'runtime',
        pinned: releasePin.version,
        current: currentPin.version,
        message: 'Release capability pin does not match this runtime exactly (strict pin mode).'
      }]
    };
  }
  const issues = [];
  if (!isSemverCompatible(releasePin.version, currentPin.version)) {
    issues.push({
      code: 'runtime-incompatible',
      target: 'runtime',
      pinned: releasePin.version,
      current: currentPin.version,
      message: describeIncompatibility('Runtime', releasePin.version, currentPin.version)
    });
  }
  const pinnedCapabilities = Array.isArray(releasePin.capabilities) ? releasePin.capabilities : [];
  const currentCapabilities = Array.isArray(currentPin.capabilities) ? currentPin.capabilities : [];
  const currentByType = new Map(currentCapabilities.map(cap => [cap.type, cap]));
  const pinnedByType = new Map(pinnedCapabilities.map(cap => [cap.type, cap]));

  for (const pinnedCap of pinnedCapabilities) {
    const currentCap = currentByType.get(pinnedCap.type);
    if (!currentCap) {
      issues.push({
        code: 'missing-capability',
        target: pinnedCap.type,
        pinned: pinnedCap.version,
        current: null,
        message: 'Pinned capability "' + pinnedCap.type + '" is missing from this runtime.'
      });
      continue;
    }
    if (currentCap.provider !== pinnedCap.provider) {
      issues.push({
        code: 'provider-mismatch',
        target: pinnedCap.type,
        pinned: pinnedCap.provider,
        current: currentCap.provider,
        message: 'Capability "' + pinnedCap.type + '" provider changed from "' + pinnedCap.provider + '" to "' + currentCap.provider + '".'
      });
      continue;
    }
    if (!isSemverCompatible(pinnedCap.version, currentCap.version)) {
      issues.push({
        code: 'capability-version-incompatible',
        target: pinnedCap.type,
        pinned: pinnedCap.version,
        current: currentCap.version,
        message: describeIncompatibility('Capability "' + pinnedCap.type + '"', pinnedCap.version, currentCap.version)
      });
    }
  }

  for (const currentCap of currentCapabilities) {
    if (currentCap.provider !== 'sintheto' && !pinnedByType.has(currentCap.type)) {
      issues.push({
        code: 'pack-configuration-drift',
        target: currentCap.type,
        pinned: null,
        current: currentCap.provider + '@' + currentCap.version,
        message: 'Optional capability "' + currentCap.type + '" (' + currentCap.provider + ') was not part of the pinned release configuration.'
      });
    }
  }

  return {
    compatible: issues.length === 0,
    exactMatch: false,
    mode: 'semver',
    pinnedRuntime: releasePin.version,
    currentRuntime: currentPin.version,
    issues
  };
}

function checkedReleaseState(release, pin, registry, { strictPin = false } = {}) {
  const pinCheck = evaluateReleasePin(release.pin, pin, { strictPin });
  if (!pinCheck.compatible) {
    throw new Error('Release capability pin does not match this runtime. ' +
      pinCheck.issues.map(issue => issue.message).join(' ') +
      ' Use a compatible runtime version and pack configuration.');
  }
  const apps = new Map();
  for (const definition of release.definitions) {
    const app = validate(definition, registry);
    if (apps.has(app.id)) throw new Error('Duplicate released app: ' + app.id);
    apps.set(app.id, app);
  }
  return { apps, pinCheck };
}

function checkedApps(release, pin, registry, options) {
  return checkedReleaseState(release, pin, registry, options).apps;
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

const compatible = (before, after, registry) =>
  fingerprint(persistedContract(before, registry)) === fingerprint(persistedContract(after, registry));

export class ReleaseDataError extends Error {
  constructor(report) {
    super('Release data check failed: ' + report.affectedRecords + ' affected records, ' + report.issues +
      ' issues. Run check-release for the report before planning a migration.');
    this.report = report;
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

async function prepareSnapshot(drafts, registry, pin) {
  const { apps, errors } = await loadApps(drafts, registry);
  if (errors.length) throw new Error('Release validation failed: ' + errors.join('; '));
  if (!apps.size) throw new Error('No JSON app definitions found in ' + drafts);
  const definitions = [...apps.values()].sort((a, b) => a.id.localeCompare(b.id));
  return { id: fingerprint({ definitions, pin }), pin, definitions };
}

const requireDirect = ledger => {
  if (ledger.reviewRequired) throw new Error('This release directory requires a separate review. Stage the change and approve it from another host account.');
};

function inspectTarget(ledger, target, pin, registry, storage, options) {
  const after = checkedApps(target, pin, registry, options);
  const active = activeRelease(ledger);
  const before = active && checkedApps(active, pin, registry, options);
  const contractCompatible = !before || compatible(before, after, registry);
  return { current: ledger.active, candidate: target.id, contractCompatible,
    ...(storage ? assessReleaseData({ before, after, registry, storage }) : {}) };
}

function checkTarget(ledger, target, pin, registry, storage, options) {
  if ((ledger.dataCheckRequired || ledger.pending?.dataChecked) && !storage) {
    throw new Error('This release requires a record storage check. Provide the active record store.');
  }
  if (ledger.recordStore && storage?.releaseIdentity !== ledger.recordStore) {
    throw new Error('Use the record directory enrolled for this release ledger.');
  }
  if (storage?.releaseIdentity !== undefined && (typeof storage.releaseIdentity !== 'string' ||
    !digestPattern.test(storage.releaseIdentity))) throw new TypeError('Invalid record store identity.');
  const report = inspectTarget(ledger, target, pin, registry, storage, options);
  if (report.issues) throw new ReleaseDataError(report);
  if (!report.contractCompatible) {
    throw new Error('This release changes app IDs, access, entities, or actions. Managed rollback requires a compatible data contract.');
  }
  if (storage) ledger.dataCheckRequired = true;
  if (storage?.releaseIdentity) ledger.recordStore = storage.releaseIdentity;
}

export async function checkRelease({ drafts, directory, registry, storage, strictPin = false }) {
  if (!storage || typeof storage.read !== 'function') throw new TypeError('A record storage reader is required.');
  const pin = runtimePin(registry);
  const ledger = await openLedger(directory, true);
  return inspectTarget(ledger, await prepareSnapshot(drafts, registry, pin), pin, registry, storage, { strictPin });
}

function activate(ledger, target, type, review) {
  if (ledger.active === target.id) return false;
  if (!ledger.releases.some(entry => entry.id === target.id)) {
    if (ledger.releases.length === maxReleases) throw new Error('Release history reached its 50-version limit.');
    ledger.releases.push(target);
  }
  recordOperation(ledger, type, target.id, review);
  ledger.active = target.id;
  return true;
}

export async function publishRelease({ drafts, directory, registry, storage, strictPin = false }) {
  const pin = runtimePin(registry);
  return editLedger(directory, async ledger => {
    requireDirect(ledger);
    const target = await prepareSnapshot(drafts, registry, pin);
    const [wasRequired, wasBound] = [ledger.dataCheckRequired, ledger.recordStore];
    checkTarget(ledger, target, pin, registry, storage, { strictPin });
    return activate(ledger, target, 'publish') || wasRequired !== ledger.dataCheckRequired || wasBound !== ledger.recordStore;
  });
}

// resolveOperator belongs to trusted host code. The CLI never accepts an actor from arguments or environment.
export async function stageRelease({ drafts, rollbackId, directory, registry, storage, resolveOperator = localIdentity, strictPin = false }) {
  if ((drafts === undefined) === (rollbackId === undefined) || (rollbackId !== undefined &&
      (typeof rollbackId !== 'string' || !digestPattern.test(rollbackId)))) {
    throw new Error('Choose a drafts directory or a full rollback release ID.');
  }
  const preparedBy = effectiveOperator(resolveOperator), pin = runtimePin(registry);
  let result;
  await editLedger(directory, async ledger => {
    const type = drafts === undefined ? 'rollback' : 'publish';
    const target = drafts === undefined ? ledger.releases.find(entry => entry.id === rollbackId) :
      await prepareSnapshot(drafts, registry, pin);
    if (!target) throw new Error('Release ID was not found.');
    if (target.id === ledger.active) throw new Error('This snapshot is already active.');
    checkTarget(ledger, target, pin, registry, storage, { strictPin });
    ledger.reviewRequired = true;
    const supersedes = ledger.pending?.id;
    ledger.pending = { id: randomUUID(), type, target, previous: ledger.active, preparedBy,
      preparedAt: new Date().toISOString(), ...(storage ? { dataChecked: true } : {}) };
    recordOperation(ledger, 'stage-' + type, target.id, { id: ledger.pending.id, preparedBy,
      preparedAt: ledger.pending.preparedAt, ...(supersedes ? { supersedes } : {}) });
    result = reviewSummary(ledger.pending);
    return true;
  });
  return result;
}

export async function approveRelease({ reviewId, directory, registry, storage, resolveOperator = localIdentity, strictPin = false }) {
  if (typeof reviewId !== 'string' || !reviewPattern.test(reviewId)) throw new Error('Use the full release review ID.');
  const approver = effectiveOperator(resolveOperator), pin = runtimePin(registry);
  return editLedger(directory, ledger => {
    const pending = ledger.pending;
    if (pending?.id !== reviewId) throw new Error('Release review is missing or no longer current.');
    if (pending.preparedBy.uid === approver.uid) throw new Error('A different host account must approve this release.');
    checkTarget(ledger, pending.target, pin, registry, storage, { strictPin });
    const review = { id: pending.id, preparedBy: pending.preparedBy, preparedAt: pending.preparedAt, approver };
    if (!activate(ledger, pending.target, pending.type, review)) throw new Error('The reviewed release is already active.');
    delete ledger.pending;
    return true;
  });
}

export async function rollbackRelease({ id, directory, registry, storage, strictPin = false }) {
  if (typeof id !== 'string' || !digestPattern.test(id)) throw new Error('Use the full release ID.');
  const pin = runtimePin(registry);
  return editLedger(directory, ledger => {
    requireDirect(ledger);
    const target = ledger.releases.find(entry => entry.id === id);
    if (!target) throw new Error('Release ID was not found.');
    checkTarget(ledger, target, pin, registry, storage, { strictPin });
    if (ledger.active === id) return Boolean(storage);
    recordOperation(ledger, 'rollback', id);
    ledger.active = id;
    return true;
  });
}

function reviewSummary({ id, type, target, previous, preparedBy, preparedAt, dataChecked }) {
  return { id, type, release: target.id, previous, preparedBy, preparedAt,
    checks: ['Blueprint validation', 'Runtime capability pin', ...(previous ? ['Managed data contract compatibility'] : []), ...(dataChecked ? ['Record storage compatibility'] : [])],
    summary: target.definitions.map(describeRelease) };
}
export async function releaseStatus(directory) {
  const ledger = await openLedger(directory);
  return {
    active: ledger.active,
    ...(ledger.dataCheckRequired ? { dataCheckRequired: true } : {}),
    ...(ledger.reviewRequired ? { reviewRequired: true, pendingReview: ledger.pending ? reviewSummary(ledger.pending) : null } : {}),
    operations: ledger.operations ?? [],
    releases: ledger.releases.map(({ id, pin, definitions }) => ({
      id, pin, apps: definitions.map(app => app.id), summary: definitions.map(describeRelease)
    }))
  };
}

export async function checkRuntimeUpgrade({ directory, registry, storage, strictPin = false }) {
  if (storage !== undefined && typeof storage.read !== 'function') {
    throw new TypeError('storage must provide a read function.');
  }
  const ledger = await openLedger(directory);
  const release = activeRelease(ledger);
  if (!release) throw new Error('No release is published in ' + directory);
  const currentPin = runtimePin(registry);
  const pinCheck = evaluateReleasePin(release.pin, currentPin, { strictPin });
  const appChecks = [];
  const apps = new Map();
  let duplicateAppError = false;
  for (const definition of release.definitions) {
    const appId = definition?.id ?? null;
    try {
      const app = validate(definition, registry);
      if (apps.has(app.id)) {
        duplicateAppError = true;
        appChecks.push({ appId: app.id, ok: false, error: 'Duplicate released app: ' + app.id });
      } else {
        apps.set(app.id, app);
        appChecks.push({ appId: app.id, ok: true });
      }
    } catch (error) {
      appChecks.push({ appId, ok: false, error: error.message });
    }
  }
  const definitionsOk = !duplicateAppError && appChecks.every(check => check.ok);
  let dataCheck;
  if (storage && definitionsOk) {
    if (ledger.recordStore && storage.releaseIdentity && storage.releaseIdentity !== ledger.recordStore) {
      throw new Error('Use the record directory enrolled for this release ledger.');
    }
    dataCheck = assessReleaseData({ before: apps, after: apps, registry, storage });
  }
  return {
    ok: pinCheck.compatible && definitionsOk && (!dataCheck || !dataCheck.issues),
    releaseId: release.id,
    pinnedRuntime: pinCheck.pinnedRuntime,
    currentRuntime: pinCheck.currentRuntime,
    exactPinMatch: pinCheck.exactMatch,
    pinMode: pinCheck.mode,
    pinIssues: pinCheck.issues,
    appChecks,
    ...(dataCheck ? { dataCheck } : {})
  };
}

export function releaseDefinitions({ directory, registry, cache = true, recordStore, strictPin = false }) {
  const pin = runtimePin(registry);
  const build = ledger => {
    if (ledger.recordStore && recordStore !== undefined && recordStore !== ledger.recordStore) {
      throw new Error('Use the record directory enrolled for this release ledger.');
    }
    const release = activeRelease(ledger);
    if (!release) throw new Error('No release is published. Approve the staged release first.');
    const { apps, pinCheck } = checkedReleaseState(release, pin, registry, { strictPin });
    return { apps, errors: [], releaseId: release.id, pinCheck };
  };
  const snapshot = cache ? { build, revision: null, definitions: null } : null;
  return snapshot ? () => openLedger(directory, false, snapshot) : async () => build(await openLedger(directory));
}
