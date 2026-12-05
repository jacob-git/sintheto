import { createHash, randomUUID } from 'node:crypto';
import { linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fail, id, list, shape } from './validation.mjs';

const format = 'sintheto-data/1';
const slug = '[a-z][a-z0-9-]{0,47}';
const uuid = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const collectionPath = new RegExp('^(?:entities/)?' + slug + '\\.' + slug + '\\.json$');
const receiptPath = new RegExp('^receipts/' + slug + '\\.' + slug + '\\.' + uuid + '\\.json$');
const maxBytes = 64 * 1024 * 1024;
const maxFiles = 10000;
const digest = files => createHash('sha256').update(JSON.stringify(files)).digest('hex');

function boundedRead(path) {
  const status = lstatSync(path);
  if (!status.isFile() || status.size > maxBytes) fail('Expected a regular JSON file up to 64 MiB: ' + path);
  return readFileSync(path, 'utf8');
}
function validateFile(entry) {
  shape(entry, ['path', 'content'], 'snapshot entry');
  if (typeof entry.path !== 'string' || typeof entry.content !== 'string') fail('Invalid snapshot entry');
  const isReceipt = receiptPath.test(entry.path);
  if (!isReceipt && !collectionPath.test(entry.path)) fail('Unrecognized snapshot storage path: ' + entry.path);
  const value = JSON.parse(entry.content);
  if (isReceipt) {
    const receiptId = entry.path.split('.').at(-2);
    if (!value || Array.isArray(value) || value.id !== receiptId) fail('Receipt ID does not match its file name');
  } else if (!Array.isArray(value) || value.some(record => !record || typeof record.id !== 'string')) {
    fail('Invalid collection records: ' + entry.path);
  }
}

function checkedSnapshot(value) {
  shape(value, ['format', 'digest', 'files'], 'snapshot');
  if (value.format !== format || !Array.isArray(value.files) || value.files.length > maxFiles) fail('Unsupported snapshot format');
  const seen = new Set();
  for (const entry of value.files) {
    validateFile(entry);
    if (seen.has(entry.path)) fail('Duplicate snapshot path: ' + entry.path);
    seen.add(entry.path);
  }
  if (value.digest !== digest(value.files)) fail('Snapshot checksum mismatch');
  return value;
}
function snapshot(files) { return checkedSnapshot({ format, files, digest: digest(files) }); }

function writeNewSnapshot(path, value) {
  const data = JSON.stringify(value, null, 2) + '\n';
  if (Buffer.byteLength(data) > maxBytes) fail('Snapshot exceeds 64 MiB');
  const temp = join(dirname(path), '.sintheto-backup-' + randomUUID() + '.tmp');
  try {
    writeFileSync(temp, data, { flag: 'wx', mode: 0o600 });
    linkSync(temp, path);
  } finally {
    try { unlinkSync(temp); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

export function backupStorage(directory, output) {
  const files = [];
  let size = 0;
  for (const prefix of ['', 'entities', 'receipts']) {
    const current = prefix ? join(directory, prefix) : directory;
    let status;
    try { status = lstatSync(current); }
    catch (error) { if (prefix && error.code === 'ENOENT') continue; throw error; }
    if (!status.isDirectory()) fail('Expected a storage directory: ' + current);
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = prefix ? prefix + '/' + entry.name : entry.name;
      if (!collectionPath.test(path) && !receiptPath.test(path)) continue;
      if (!entry.isFile()) fail('Refusing non-regular snapshot storage entry: ' + path);
      const content = boundedRead(join(directory, path));
      size += Buffer.byteLength(content);
      if (size > maxBytes || files.length >= maxFiles) fail('Storage exceeds snapshot limits');
      files.push({ path, content });
    }
  }
  writeNewSnapshot(output, snapshot(files));
  return files.length;
}

export function restoreStorage(input, directory) {
  const files = checkedSnapshot(JSON.parse(boundedRead(input))).files;
  // Directories must not exist. Reserve the new target before writes, and clean up only our new directory on error.
  mkdirSync(directory, { mode: 0o700 });
  try {
    for (const entry of files) {
      const path = join(directory, entry.path);
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      writeFileSync(path, entry.content, { flag: 'wx', mode: 0o600 });
    }
  } catch (error) {
    rmSync(directory, { recursive: true, force: true });
    throw error;
  }
  return files.length;
}

export function migrateStorage(input, planFile, output) {
  const original = checkedSnapshot(JSON.parse(boundedRead(input)));
  const plan = JSON.parse(boundedRead(planFile));
  list(plan, 'migration plan');
  const byPath = new Map();
  for (const entry of plan) {
    shape(entry, ['app', 'workflow', 'states'], 'workflow state migration');
    id(entry.app, 'migration app'); id(entry.workflow, 'migration workflow');
    if (!entry.states || Array.isArray(entry.states) || typeof entry.states !== 'object' ||
        !Object.keys(entry.states).length || Object.keys(entry.states).length > 100) fail('Expected a state mapping');
    for (const [from, to] of Object.entries(entry.states)) {
      id(from, 'old state'); id(to, 'new state');
    }
    const path = entry.app + '.' + entry.workflow + '.json';
    if (byPath.has(path)) fail('Duplicate migration for ' + path);
    byPath.set(path, entry.states);
  }
  const files = original.files.map(entry => {
    const map = byPath.get(entry.path);
    if (!map) return entry;
    byPath.delete(entry.path);
    const rename = value => Object.hasOwn(map, value) ? map[value] : value;
    const rows = JSON.parse(entry.content);
    for (const row of rows) {
      if (typeof row.state !== 'string') fail('Cannot migrate a record without a workflow state');
      row.state = rename(row.state);
      if (row.run?.timer) {
        row.run.timer.state = rename(row.run.timer.state);
        row.run.timer.next = rename(row.run.timer.next);
      }
      for (const job of row.run?.jobs ?? []) {
        // Completed jobs and existing receipts are audit records, not live definitions.
        if (job.status === 'pending') job.state = rename(job.state);
      }
    }
    return { ...entry, content: JSON.stringify(rows) + '\n' };
  });
  if (byPath.size) fail('Migration refers to a workflow not found in the snapshot: ' + [...byPath.keys()].join(', '));
  writeNewSnapshot(output, snapshot(files));
  return plan.length;
}
