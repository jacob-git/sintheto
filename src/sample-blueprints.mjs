import { lstat, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Only these shipped files are intended for sharing. Custom directories and
// newly added definitions do not opt in by inheriting a sample app ID.
const samples = new Map([
  ['../apps/', ['directory', 'expenses', 'hospital-facilities', 'inventory', 'northline', 'onboarding', 'requests', 'review', 'volunteers', 'website']],
  ['../examples/mock-catalog/apps/', [['equipment', 'equipment-catalog'], ['supplies', 'supplies-catalog']]],
  ['../examples/pallattu-charts/apps/', [['status', 'status-chart']]],
  ['../examples/pallattu-deck/apps/', [['overview', 'operations-overview']]],
  ['../examples/pallattu-forms/apps/', [['inventory-form', 'inventory-form']]],
  ['../examples/pallattu-table/apps/', [['requests', 'requests-table']]]
].map(([path, files]) => [resolve(fileURLToPath(new URL(path, import.meta.url))), files]));

export async function loadSampleBlueprints(directory) {
  const files = samples.get(resolve(directory)) ?? [];
  const shared = [];
  for (const entry of files) {
    const [name, id] = typeof entry === 'string' ? [entry, entry] : entry;
    const file = resolve(directory, name + '.json');
    try {
      const info = await lstat(file);
      if (!info.isFile() || info.size > 128 * 1024) continue;
      const app = JSON.parse(await readFile(file, 'utf8'));
      if (app?.id === id) shared.push(app);
    } catch { /* The normal loader reports missing or invalid definitions. */ }
  }
  return shared;
}
