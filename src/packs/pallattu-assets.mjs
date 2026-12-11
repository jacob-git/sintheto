import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

export const pallattuVersion = '0.4.0';
export const supportedPallattuVersions = Object.freeze(['0.4.0', '0.5.0', '1.4.0']);
export const pallattuFormsVersion = '1.4.0';
export const supportedPallattuFormsVersions = Object.freeze(['1.4.0']);

// The host chooses fixed, reviewed packages. An app definition never supplies a package or file name.
export function readPallattuPackage(name, { fromDirectory = process.cwd(), dependencies = [], version } = {}) {
  if (version !== undefined && !supportedPallattuVersions.includes(version)) {
    throw new Error('Unsupported @pallattu/' + name + ' version: ' + version + '. Supported versions: ' + supportedPallattuVersions.join(', ') + '.');
  }
  const require = createRequire(join(fromDirectory, 'package.json'));
  let root;
  try { root = dirname(dirname(require.resolve('@pallattu/' + name))); }
  catch {
    const label = version ?? pallattuVersion;
    throw new Error('Install @pallattu/' + name + '@' + label + ' before enabling this pack.');
  }
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const installedVersion = manifest.version;
  const imported = manifest.dependencies ?? {};
  const expected = dependencies.map(dependency => '@pallattu/' + dependency);
  const validVersion = version ? installedVersion === version : supportedPallattuVersions.includes(installedVersion);
  if (manifest.name !== '@pallattu/' + name || !validVersion ||
      Object.keys(imported).length !== expected.length || expected.some(key => imported[key] !== installedVersion) ||
      ['optionalDependencies', 'peerDependencies'].some(key => Object.keys(manifest[key] ?? {}).length) ||
      manifest.bundleDependencies?.length || manifest.bundledDependencies?.length) {
    const label = version ?? supportedPallattuVersions.join(' or ');
    throw new Error('Expected the verified first-party dependency graph for @pallattu/' + name + '@' + label + '.');
  }
  return {
    root,
    version: installedVersion,
    esm: () => readFileSync(join(root, 'dist', 'index.es.js')),
    umd: () => readFileSync(join(root, 'dist', 'index.umd.cjs')),
    deckCss: () => readFileSync(join(root, 'dist', 'pallattu-deck.css'))
  };
}
