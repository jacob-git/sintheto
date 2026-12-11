import { readFileSync } from 'node:fs';
import { pallattuFormsVersion, pallattuVersion, supportedPallattuFormsVersions, supportedPallattuVersions } from './packs/pallattu-assets.mjs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

export const compatibilityMatrix = Object.freeze({
  runtimeVersion: pkg.version,
  blueprintVersion: 1,
  connectorContract: 'v1',
  pallattuDefaultVersion: pallattuVersion,
  supportedPallattuVersions,
  packs: Object.freeze({
    'mock-catalog': Object.freeze({
      id: 'mock-catalog',
      supportedVersions: Object.freeze(['1.0.0']),
      capabilities: Object.freeze(['connector-table']),
      connectors: Object.freeze({ 'demo-catalog': Object.freeze(['list']) }),
      permissions: Object.freeze(['fixtures:read']),
      configuration: 'Install with registry.installPack(mockCatalogPack, ["fixtures:read"]) or installCatalogRehearsal(registry).',
      dataAccess: 'Read-only fixture rows declared by pack code; zero network calls or secret exposure.',
      upgradeBehavior: 'Additive connector operations and optional inputs stay compatible across 1.x.',
      fallback: 'Renders an accessible status notice ("Catalog data is unavailable. Refresh to try again.") when unavailable.'
    }),
    '@pallattu/table': Object.freeze({
      id: '@pallattu/table',
      supportedVersions: supportedPallattuVersions,
      capabilities: Object.freeze(['table']),
      connectors: Object.freeze({}),
      permissions: Object.freeze([]),
      configuration: 'Install @pallattu/table (0.4.0 or 0.5.0) and call registerPallattuTable(registry) on host startup.',
      dataAccess: 'Receives only projected workflow keys (id, text, state) with editing and export disabled.',
      upgradeBehavior: '0.4.0 to 0.5.0 preserves PallattuTable(mount, config) while requiring verified exact dependency manifests.',
      fallback: 'Server-rendered HTML table inside [data-table-fallback] stays interactive without enhancement scripts.'
    }),
    '@pallattu/charts': Object.freeze({
      id: '@pallattu/charts',
      supportedVersions: supportedPallattuVersions,
      capabilities: Object.freeze(['chart']),
      connectors: Object.freeze({}),
      permissions: Object.freeze([]),
      configuration: 'Install @pallattu/charts (0.4.0 or 0.5.0) and call registerPallattuChart(registry) on host startup.',
      dataAccess: 'Receives only aggregated workflow counts ({ state, count }); raw records are never serialized.',
      upgradeBehavior: '0.4.0 to 0.5.0 preserves PallattuChart(mount, config) and bar/line/pie chart kinds.',
      fallback: 'Accessible HTML counts table (countsTable) renders state totals even when client scripts fail or are absent.'
    }),
    '@pallattu/deck': Object.freeze({
      id: '@pallattu/deck',
      supportedVersions: supportedPallattuVersions,
      capabilities: Object.freeze(['dashboard']),
      connectors: Object.freeze({}),
      permissions: Object.freeze([]),
      configuration: 'Install matching versions of @pallattu/deck and sibling @pallattu/{data,layout,charts,table} packages and call registerPallattuDeck(registry).',
      dataAccess: 'Receives aggregated workflow count datasets in locked view-only mode (showToolbar: false, allowEdit/Export/Share: false).',
      upgradeBehavior: 'Requires identical exact version across @pallattu/deck and all four sibling @pallattu/* packages.',
      fallback: 'Server-rendered HTML counts tables below [data-deck-mount] remain visible when deck enhancement is inactive.'
    }),
    '@pallattu/forms': Object.freeze({
      id: '@pallattu/forms',
      supportedVersions: supportedPallattuFormsVersions,
      capabilities: Object.freeze(['pallattu-form']),
      connectors: Object.freeze({}),
      permissions: Object.freeze([]),
      configuration: `Install @pallattu/forms (${pallattuFormsVersion}) and call registerPallattuForms(registry) on host startup.`,
      dataAccess: 'Receives only declared entity field metadata and non-archived reference labels; submits through standard POST actions with server validation.',
      upgradeBehavior: 'Enhances [data-form-mount] with PallattuForm while preserving fallback HTML form inside [data-form-fallback].',
      fallback: 'Server-rendered HTML form inside [data-form-fallback] stays usable when client enhancement is inactive.'
    })
  })
});

function fallbackForPack(id) {
  return compatibilityMatrix.packs[id]?.fallback ??
    'Disable blocks requiring this pack, install an exact supported version, or render a built-in fallback block.';
}

export function diagnoseCompatibility({ registry, requirements = {} } = {}) {
  if (!registry || typeof registry.catalogEntries !== 'function' || typeof registry.catalogConnectors !== 'function') {
    throw new TypeError('diagnoseCompatibility requires a capability registry instance.');
  }

  const installedPacks = typeof registry.installedPacks === 'function' ? registry.installedPacks() : [];
  const capabilities = registry.catalogEntries();
  const connectors = registry.catalogConnectors();

  const packVersions = new Map(installedPacks.map(pack => [pack.id, pack.version]));
  const capabilityMap = new Map(capabilities.map(entry => [entry.type, entry]));
  for (const entry of capabilities) {
    const provider = entry.metadata?.provider;
    const version = entry.metadata?.version;
    if (provider && version && !packVersions.has(provider)) {
      packVersions.set(provider, version);
    }
  }
  const connectorMap = new Map(connectors.map(entry => [entry.name, entry]));

  const issues = [];

  for (const req of requirements.packs ?? []) {
    const actualVersion = packVersions.get(req.id) ?? null;
    const spec = compatibilityMatrix.packs[req.id];
    if (!actualVersion) {
      issues.push({
        code: 'missing-pack',
        target: req.id,
        expectedVersion: req.version ?? spec?.supportedVersions.join(' | ') ?? null,
        actualVersion: null,
        message: 'Pack "' + req.id + '" is not installed on this host.',
        fallback: fallbackForPack(req.id)
      });
      continue;
    }
    const supported = spec ? spec.supportedVersions.includes(actualVersion) : true;
    const matchesRequested = req.version ? actualVersion === req.version : true;
    if (!supported || !matchesRequested) {
      issues.push({
        code: 'version-mismatch',
        target: req.id,
        expectedVersion: req.version ?? spec.supportedVersions.join(' | '),
        actualVersion,
        message: 'Pack "' + req.id + '" is at version ' + actualVersion + ', expected ' + (req.version ?? spec.supportedVersions.join(' or ')) + '.',
        fallback: fallbackForPack(req.id)
      });
    }
  }

  for (const req of requirements.capabilities ?? []) {
    const cap = capabilityMap.get(req.type);
    if (!cap) {
      issues.push({
        code: 'missing-capability',
        target: req.type,
        expectedVersion: req.version ?? null,
        actualVersion: null,
        message: 'Capability "' + req.type + '" is not registered on this host.',
        fallback: 'Install the pack providing "' + req.type + '" or replace the block with a built-in table/text block.'
      });
      continue;
    }
    const actualVersion = cap.metadata?.version ?? null;
    if (req.version && actualVersion !== req.version) {
      issues.push({
        code: 'version-mismatch',
        target: req.type,
        expectedVersion: req.version,
        actualVersion,
        message: 'Capability "' + req.type + '" is registered at version ' + (actualVersion ?? 'unversioned') + ', expected ' + req.version + '.',
        fallback: fallbackForPack(cap.metadata?.provider ?? '')
      });
    }
  }

  for (const req of requirements.connectors ?? []) {
    const conn = connectorMap.get(req.name);
    if (!conn) {
      issues.push({
        code: 'missing-connector',
        target: req.name,
        expectedVersion: null,
        actualVersion: null,
        message: 'Connector "' + req.name + '" is not installed or granted for this host/app.',
        fallback: 'Grant "' + req.name + '" on host startup or render cached local entities with a stale-data notice.'
      });
      continue;
    }
    for (const opId of req.operations ?? []) {
      if (!Object.hasOwn(conn.operations, opId)) {
        issues.push({
          code: 'missing-operation',
          target: req.name + '.' + opId,
          expectedVersion: null,
          actualVersion: null,
          message: 'Connector operation "' + req.name + '.' + opId + '" is unavailable on this host.',
          fallback: 'Upgrade the "' + req.name + '" pack or verify tenant connectorGrants include "' + req.name + '.' + opId + '".'
        });
      }
    }
  }

  return Object.freeze({
    ok: issues.length === 0,
    runtimeVersion: compatibilityMatrix.runtimeVersion,
    installed: Object.freeze({
      packs: [...packVersions.entries()].map(([id, version]) => ({ id, version })),
      capabilities: capabilities.map(entry => ({
        type: entry.type,
        provider: entry.metadata?.provider ?? 'builtin',
        version: entry.metadata?.version ?? compatibilityMatrix.runtimeVersion
      })),
      connectors: connectors.map(entry => ({
        name: entry.name,
        operations: Object.keys(entry.operations)
      }))
    }),
    issues: Object.freeze(issues)
  });
}
