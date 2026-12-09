import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const semverPattern = /^\d+\.\d+\.\d+$/;

function parseSemver(version, label) {
  if (typeof version !== 'string' || !semverPattern.test(version)) {
    throw new Error(label + ' must be a plain X.Y.Z semantic version: ' + String(version));
  }
  return version.split('.').map(Number);
}

function compareSemver(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

export function computeNextVersion(localVersion, publishedVersion) {
  const localParts = parseSemver(localVersion, 'Local package.json version');
  if (!publishedVersion) return localVersion;
  const publishedParts = parseSemver(publishedVersion, 'Published npm version');
  if (compareSemver(localParts, publishedParts) > 0) return localVersion;
  return publishedParts[0] + '.' + publishedParts[1] + '.' + (publishedParts[2] + 1);
}

export function fetchPublishedVersion(packageName, registry = 'https://registry.npmjs.org') {
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const res = spawnSync(npmCmd, ['view', packageName, 'version', '--registry=' + registry], {
    encoding: 'utf8',
    shell: process.platform === 'win32'
  });
  if (res.status === 0) {
    const version = (res.stdout || '').trim();
    return version || null;
  }
  const combined = (res.stderr || '') + '\n' + (res.stdout || '');
  if (/E404|404 Not Found|is not in this registry/i.test(combined)) {
    return null;
  }
  throw new Error('Unable to query npm registry: ' + (combined.trim() || 'exit ' + res.status));
}

function runCli(argv = process.argv.slice(2)) {
  const apply = argv.includes('--apply');
  const pkgPath = resolve('package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const published = fetchPublishedVersion(pkg.name);
  const next = computeNextVersion(pkg.version, published);
  if (apply && next !== pkg.version) {
    pkg.version = next;
    writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
  }
  console.log(next);
}

const isEntry = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  runCli();
}
