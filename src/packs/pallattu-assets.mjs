import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

export const pallattuVersion = '0.4.0';

// The host chooses fixed, reviewed packages. An app definition never supplies a package or file name.
export function readPallattuPackage(name, { fromDirectory = process.cwd(), dependencies = [] } = {}) {
  const require = createRequire(join(fromDirectory, 'package.json'));
  let root;
  try { root = dirname(dirname(require.resolve('@pallattu/' + name))); }
  catch {
    throw new Error('Install @pallattu/' + name + '@' + pallattuVersion + ' before enabling this pack.');
  }
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const imported = manifest.dependencies ?? {};
  const expected = dependencies.map(dependency => '@pallattu/' + dependency);
  if (manifest.name !== '@pallattu/' + name || manifest.version !== pallattuVersion ||
      Object.keys(imported).length !== expected.length || expected.some(key => imported[key] !== pallattuVersion) ||
      ['optionalDependencies', 'peerDependencies'].some(key => Object.keys(manifest[key] ?? {}).length) ||
      manifest.bundleDependencies?.length || manifest.bundledDependencies?.length) {
    throw new Error('Expected the verified first-party dependency graph for @pallattu/' + name + '@' + pallattuVersion + '.');
  }
  return {
    root,
    esm: () => readFileSync(join(root, 'dist', 'index.es.js')),
    umd: () => readFileSync(join(root, 'dist', 'index.umd.cjs')),
    deckCss: () => readFileSync(join(root, 'dist', 'pallattu-deck.css'))
  };
}
