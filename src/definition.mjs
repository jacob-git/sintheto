import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parse } from 'yaml';

const slug = /^[a-z][a-z0-9-]{0,47}$/;
function fail(message) { throw new Error(message); }
function shape(value, keys, at) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(at + ' must be a map');
  for (const key of Object.keys(value)) if (!keys.includes(key)) fail(at + ': unknown key ' + key);
}
function text(value, at, limit = 200) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) {
    fail(at + ' must be a non-empty string up to ' + limit + ' characters');
  }
}
function id(value, at) {
  if (typeof value !== 'string' || !slug.test(value)) fail(at + ' must be a lowercase slug');
}
function list(value, at) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 100) {
    fail(at + ' must be a list of 1 to 100 entries');
  }
}
export function validate(app) {
  shape(app, ['version', 'id', 'title', 'blocks'], 'app');
  if (app.version !== 1) fail('version must be 1');
  id(app.id, 'app.id'); text(app.title, 'app.title'); list(app.blocks, 'app.blocks');
  const workflows = new Set();
  for (const [i, block] of app.blocks.entries()) {
    const at = 'blocks[' + i + ']';
    if (block?.type === 'text') {
      shape(block, ['type', 'heading', 'body'], at);
      text(block.heading, at + '.heading'); text(block.body, at + '.body', 4000);
      continue;
    }
    if (block?.type !== 'workflow') fail(at + ': unsupported block type');
    shape(block, ['type', 'id', 'heading', 'fieldLabel', 'initial', 'states'], at);
    id(block.id, at + '.id'); text(block.heading, at + '.heading');
    text(block.fieldLabel, at + '.fieldLabel'); list(block.states, at + '.states');
    if (workflows.has(block.id)) fail(at + ': duplicate workflow id');
    workflows.add(block.id);
    const states = new Set();
    for (const state of block.states) {
      shape(state, ['id', 'label', 'next'], at + '.state');
      id(state.id, at + '.state.id'); text(state.label, at + '.state.label');
      if (states.has(state.id)) fail(at + ': duplicate state id');
      states.add(state.id);
      if (Object.hasOwn(state, 'next') && !Array.isArray(state.next)) fail(at + ': next must be a list');
    }
    if (!states.has(block.initial)) fail(at + ': initial state does not exist');
    for (const state of block.states) {
      if (new Set(state.next).size !== (state.next?.length ?? 0)) fail(at + ': duplicate transition');
      for (const next of state.next ?? []) if (!states.has(next)) fail(at + ': unknown target state');
    }
  }
  return app;
}

export async function loadApps(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const groups = new Map();
  const errors = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isFile() || !/\.ya?ml$/i.test(entry.name)) continue;
    try {
      const data = await readFile(join(directory, entry.name));
      if (data.length > 128 * 1024) fail('definition exceeds 128 KiB');
      const app = validate(parse(data.toString('utf8'), { maxAliasCount: 0 }));
      if (!groups.has(app.id)) groups.set(app.id, []);
      groups.get(app.id).push(app);
    } catch (error) {
      errors.push(entry.name + ': ' + error.message);
    }
  }
  const apps = new Map();
  for (const [key, definitions] of groups) {
    if (definitions.length === 1) apps.set(key, definitions[0]);
    else errors.push('Duplicate app id: ' + key);
  }
  return { apps, errors };
}
