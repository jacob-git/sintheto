import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { appReview } from '../src/app-review.mjs';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { validate } from '../src/definition.mjs';
import { installCatalogRehearsal } from '../src/packs/mock-catalog.mjs';
import { loadStarterBlueprint } from '../src/starter-templates.mjs';

test('app review groups record, permission and integration changes and calls out approvals', async () => {
  const registry = createBuiltinRegistry();
  installCatalogRehearsal(registry);
  const admin = await loadStarterBlueprint('admin-operations');
  const facilities = JSON.parse(await readFile('apps/hospital-facilities.json', 'utf8'));
  const equipment = JSON.parse(await readFile('examples/mock-catalog/apps/equipment.json', 'utf8'));
  // Each pair is validated in its own app, as in Studio.
  const expanded = structuredClone(admin);
  expanded.access.readRoles.push('auditor');
  const permission = appReview(validate(admin, registry), validate(expanded, registry), registry);
  assert.match(permission, /Permissions · 1[\s\S]*App access[\s\S]*readRoles \/ #3: <code>Not set<\/code> → <code>auditor<\/code>/);
  assert.match(permission, /access owner confirm/);
  const renamed = structuredClone(facilities);
  renamed.entities[0].fields[0].label = '<Inventory label>';
  const records = appReview(validate(facilities, registry), validate(renamed, registry), registry);
  assert.match(records, /Records · 1[\s\S]*&lt;Inventory label&gt;[\s\S]*migration plan/);
  const changed = structuredClone(equipment);
  changed.blocks[0].input.catalog = 'supplies';
  const integration = appReview(validate(equipment, registry), validate(changed, registry), registry);
  assert.match(integration, /Integrations · 1[\s\S]*input \/ catalog: <code>equipment<\/code> → <code>supplies<\/code>/);
  assert.match(integration, /integration owner confirm/);
  assert.match(integration, /Pages · 0/);
});
