import { readFile } from 'node:fs/promises';

const entries = [
  { id: 'purchase-approvals', name: 'Purchase approvals', tag: 'Operations workspace', kind: 'workflow',
    detail: 'Route purchase requests by amount and track decisions in a live register.',
    file: '../apps/northline.json', fixtures: '../examples/northline-fixtures.json' },
  { id: 'service-desk', name: 'Service desk', tag: 'Operations workspace', kind: 'workflow',
    detail: 'Collect internal requests, assign work, and track it to resolution.',
    file: '../examples/templates/service-desk.json', fixtures: '../examples/templates/service-desk-fixtures.json' },
  { id: 'asset-register', name: 'Asset register', tag: 'Adaptive catalog', kind: 'data',
    detail: 'Search equipment and check its readiness, owner, and assigned location.',
    file: '../examples/templates/asset-register.json', fixtures: '../examples/templates/asset-register-fixtures.json' },
  { id: 'church-ministry', name: 'Church Ministry Hub', tag: 'Scheduling workspace', kind: 'data',
    detail: 'Plan services, fill serving slots, and give volunteers a quick assignment view.',
    file: '../examples/templates/church-ministry.json', fixtures: '../examples/templates/church-ministry-fixtures.json' },
  { id: 'hospital-facilities', name: 'Hospital Facilities Desk', tag: 'Equipment operations', kind: 'workflow',
    detail: 'Keep the equipment board in sync with fault reports, repairs, and releases.',
    file: '../examples/templates/hospital-facilities.json', fixtures: '../examples/templates/hospital-facilities-fixtures.json' },
  { id: 'admin-operations', name: 'Admin Operations Desk', tag: 'Role-based workflow', kind: 'workflow',
    detail: 'Submit a request, switch demo roles, and verify that even a reviewer cannot approve their own request.',
    file: '../examples/templates/admin-operations.json', fixtures: '../examples/templates/admin-operations-fixtures.json' },
  { id: 'resource-hub', name: 'Team resource hub', tag: 'Editorial site', kind: 'content',
    detail: 'Give people a clear home for onboarding, guides, and working agreements.',
    file: '../examples/templates/resource-hub.json' }
];

export const starterCards = Object.freeze(entries.map(({ id, name, tag, kind, detail }) =>
  Object.freeze({ id, name, tag, kind, detail })));
const readJson = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
export async function loadStarter(id) {
  const match = entries.find(entry => entry.id === id);
  if (!match) return null;
  const [definition, sample] = await Promise.all([readJson(match.file), match.fixtures ? readJson(match.fixtures) : []]);
  const fixtures = id === 'purchase-approvals' ? [{ scope: 'workflow', collection: 'spend', rows: sample }] : sample;
  return { definition, fixtures };
}
