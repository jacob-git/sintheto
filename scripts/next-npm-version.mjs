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

export function computeCanaryVersion(localVersion, publishedLatest, publishedCanary, publishedVersions = []) {
  const base = computeNextVersion(localVersion, publishedLatest);
  const pattern = new RegExp('^' + base.replace(/\./g, '\\.') + '-canary\\.(\\d+)$');
  let maxCounter = 0;
  for (const candidate of [publishedCanary, ...(Array.isArray(publishedVersions) ? publishedVersions : [])]) {
    if (typeof candidate !== 'string') continue;
    const match = pattern.exec(candidate.trim());
    if (match) {
      maxCounter = Math.max(maxCounter, Number(match[1]));
    }
  }
  return base + '-canary.' + (maxCounter + 1);
}

export function resolvePublishPlan({
  channel = 'latest',
  tagName,
  localVersion,
  publishedLatest = null,
  publishedCanary = null,
  publishedVersions = []
}) {
  if (channel !== 'canary' && channel !== 'latest') {
    throw new Error('Unsupported npm publish channel: ' + String(channel));
  }
  if (tagName !== undefined && tagName !== '') {
    if (channel !== 'latest') {
      throw new Error('Tagged releases must publish to the latest channel.');
    }
    const cleanTag = String(tagName).trim().replace(/^v/, '');
    const tagParts = parseSemver(cleanTag, 'Release tag version');
    if (publishedLatest) {
      const latestParts = parseSemver(publishedLatest, 'Published npm latest version');
      if (compareSemver(tagParts, latestParts) <= 0) {
        throw new Error('Release tag ' + cleanTag + ' must be greater than published latest ' + publishedLatest + '.');
      }
    }
    return { version: cleanTag, distTag: 'latest' };
  }
  if (channel === 'canary') {
    return {
      version: computeCanaryVersion(localVersion, publishedLatest, publishedCanary, publishedVersions),
      distTag: 'canary'
    };
  }
  return { version: computeNextVersion(localVersion, publishedLatest), distTag: 'latest' };
}

export function fetchPublishedVersions(packageName, registry = 'https://registry.npmjs.org') {
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const res = spawnSync(npmCmd, ['view', packageName, 'versions', '--json', '--registry=' + registry], {
    encoding: 'utf8',
    shell: process.platform === 'win32'
  });
  if (res.status === 0) {
    const raw = (res.stdout || '').trim();
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : typeof parsed === 'string' ? [parsed] : [];
  }
  const combined = (res.stderr || '') + '\n' + (res.stdout || '');
  if (/E404|404 Not Found|is not in this registry/i.test(combined)) {
    return [];
  }
  throw new Error('Unable to query npm versions: ' + (combined.trim() || 'exit ' + res.status));
}

export function fetchPublishedDistTags(packageName, registry = 'https://registry.npmjs.org') {
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const res = spawnSync(npmCmd, ['view', packageName, 'dist-tags', '--json', '--registry=' + registry], {
    encoding: 'utf8',
    shell: process.platform === 'win32'
  });
  if (res.status === 0) {
    const raw = (res.stdout || '').trim();
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  }
  const combined = (res.stderr || '') + '\n' + (res.stdout || '');
  if (/E404|404 Not Found|is not in this registry/i.test(combined)) {
    return {};
  }
  throw new Error('Unable to query npm dist-tags: ' + (combined.trim() || 'exit ' + res.status));
}

export function fetchPublishedVersion(packageName, registry = 'https://registry.npmjs.org') {
  const tags = fetchPublishedDistTags(packageName, registry);
  return typeof tags.latest === 'string' ? tags.latest : null;
}

function readFlagValue(argv, name) {
  const index = argv.indexOf(name);
  if (index === -1) return undefined;
  return argv[index + 1];
}

function runCli(argv = process.argv.slice(2)) {
  const apply = argv.includes('--apply');
  const jsonOutput = argv.includes('--json');
  const channel = readFlagValue(argv, '--channel') ?? 'latest';
  const tagName = readFlagValue(argv, '--tag');
  const pkgPath = resolve('package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const tags = fetchPublishedDistTags(pkg.name);
  const versions = channel === 'canary' ? fetchPublishedVersions(pkg.name) : [];
  const plan = resolvePublishPlan({
    channel,
    tagName,
    localVersion: pkg.version,
    publishedLatest: tags.latest ?? null,
    publishedCanary: tags.canary ?? null,
    publishedVersions: versions
  });
  if (apply && plan.version !== pkg.version) {
    pkg.version = plan.version;
    writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
  }
  console.log(jsonOutput ? JSON.stringify(plan) : plan.version);
}

const isEntry = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  runCli();
}
