import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { fail, id, list, shape, text } from './validation.mjs';

export function validate(app, registry) {
  shape(app, ['version', 'id', 'title', 'blocks'], 'app');
  if (app.version !== 1) fail('version must be 1');
  id(app.id, 'app.id'); text(app.title, 'app.title'); list(app.blocks, 'app.blocks');
  const actionIds = new Set();
  for (const [i, block] of app.blocks.entries()) {
    const at = 'blocks[' + i + ']';
    const capability = registry.get(block?.type);
    if (!capability) fail(at + ': unsupported block type');
    capability.validate(block, at);
    if (capability.action) {
      id(block.id, at + '.id');
      if (actionIds.has(block.id)) fail(at + ': duplicate action block id');
      actionIds.add(block.id);
    }
  }
  return app;
}

export async function loadApps(directory, registry) {
  const entries = await readdir(directory, { withFileTypes: true });
  const groups = new Map();
  const errors = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isFile() || !/\.json$/i.test(entry.name)) continue;
    try {
      const data = await readFile(join(directory, entry.name));
      if (data.length > 128 * 1024) fail('definition exceeds 128 KiB');
      const app = validate(JSON.parse(data.toString('utf8')), registry);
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
