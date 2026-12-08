import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { createBuiltinRegistry } from '../src/capabilities/builtins.mjs';
import { validate } from '../src/definition.mjs';
import { createFileStorage } from '../src/storage.mjs';
import { restoreStorage } from '../src/storage-snapshot.mjs';

function parseArgs(argv) {
  const opts = {
    skipTests: false,
    withBrowser: false,
    browserDriver: null,
    browserOutput: null,
    appsDir: './apps',
    output: null
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--skip-tests') opts.skipTests = true;
    else if (arg === '--with-browser') opts.withBrowser = true;
    else if (arg === '--browser-driver' || arg === '--browser-output') {
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new Error(arg + ' needs a directory.');
      const key = arg === '--browser-driver' ? 'browserDriver' : 'browserOutput';
      if (opts[key] !== null) throw new Error(arg + ' can only be used once.');
      opts[key] = resolve(value);
    }
    else if (arg === '--apps-dir') opts.appsDir = argv[++i];
    else if (arg === '--output') opts.output = argv[++i];
    else throw new Error('Unknown verify-release option: ' + arg);
  }
  if (!opts.withBrowser && (opts.browserDriver || opts.browserOutput)) {
    throw new Error('Browser directories require --with-browser.');
  }
  return opts;
}

function runCheck(name, fn) {
  const started = performance.now();
  try {
    const detail = fn();
    return { name, ok: true, elapsedMs: Math.round((performance.now() - started) * 100) / 100, detail: detail ?? 'ok' };
  } catch (error) {
    return {
      name,
      ok: false,
      elapsedMs: Math.round((performance.now() - started) * 100) / 100,
      detail: error?.message || String(error)
    };
  }
}

function readGitCommit() {
  try { return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return 'unknown'; }
}

export function verifyRelease(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  const checks = [];

  checks.push(runCheck('dependency-audit', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
    const runtimeDeps = Object.keys(pkg.dependencies ?? {});
    const optionalDeps = Object.keys(pkg.optionalDependencies ?? {});
    const peerDeps = Object.keys(pkg.peerDependencies ?? {});
    if (runtimeDeps.length || optionalDeps.length || peerDeps.length) {
      throw new Error('Unexpected third-party runtime/optional/peer dependencies declared.');
    }
    return { version: pkg.version, private: pkg.private === true, runtimeDependencies: 0 };
  }));

  checks.push(runCheck('validate-apps', () => {
    const res = spawnSync(process.execPath, ['src/cli.mjs', 'validate', opts.appsDir], { encoding: 'utf8' });
    if (res.status !== 0) {
      throw new Error((res.stderr || res.stdout || 'Validation failed').trim());
    }
    return (res.stdout || '').trim();
  }));

  checks.push(runCheck('validate-starters', () => {
    const registry = createBuiltinRegistry();
    const templateFiles = readdirSync('examples/templates')
      .filter(name => name.endsWith('.json') && !name.endsWith('-fixtures.json'))
      .sort();
    for (const file of templateFiles) {
      const def = JSON.parse(readFileSync(join('examples/templates', file), 'utf8'));
      validate(def, registry);
    }
    return { validated: templateFiles.length };
  }));

  checks.push(runCheck('catalog-export', () => {
    const res = spawnSync(process.execPath, ['src/cli.mjs', 'catalog', '--mock-catalog'], { encoding: 'utf8' });
    if (res.status !== 0) {
      throw new Error((res.stderr || 'Catalog export failed').trim());
    }
    const catalog = JSON.parse(res.stdout);
    if (!catalog.runtimeVersion || !Array.isArray(catalog.capabilities) || !Array.isArray(catalog.connectors)) {
      throw new Error('Exported catalog is missing required fields.');
    }
    return {
      runtimeVersion: catalog.runtimeVersion,
      capabilities: catalog.capabilities.length,
      connectors: catalog.connectors.length
    };
  }));

  checks.push(runCheck('compat-fixture-restore', () => {
    const registry = createBuiltinRegistry();
    const prevDef = JSON.parse(readFileSync('test/fixtures/release-compat/previous-app.json', 'utf8'));
    validate(prevDef, registry);
    const tempDir = mkdtempSync(join(tmpdir(), 'sintheto-compat-verify-'));
    const restoredDir = join(tempDir, 'restored');
    try {
      const restoredCount = restoreStorage('test/fixtures/release-compat/previous-data.json', restoredDir);
      const store = createFileStorage(restoredDir, { readOnly: true });
      const assets = store.read('entity', 'compat-tracker', 'assets');
      const repairs = store.read('workflow', 'compat-tracker', 'repairs');
      if (assets.length !== 1 || assets[0].values?.tag !== 'AT-001' || repairs.length !== 1 || repairs[0].id !== 'rep-1') {
        throw new Error('Restored backwards-compatibility fixture records did not match expected values.');
      }
      return { restoredFiles: restoredCount, entities: assets.length, workflows: repairs.length };
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  }));

  checks.push(runCheck('pack-check', () => {
    const res = spawnSync('npm', ['pack', '--ignore-scripts', '--dry-run', '--json'], { encoding: 'utf8' });
    if (res.status !== 0) {
      throw new Error((res.stderr || res.stdout || 'npm pack check failed').trim());
    }
    const packList = JSON.parse(res.stdout);
    const files = (packList[0]?.files ?? []).map(item => item.path);
    for (const prefix of ['src/', 'apps/', 'docs/', 'examples/']) {
      if (!files.some(path => path.startsWith(prefix))) {
        throw new Error('Package tarball is missing expected directory: ' + prefix);
      }
    }
    return { fileCount: files.length, filename: packList[0]?.filename ?? null };
  }));

  if (!opts.skipTests) {
    checks.push(runCheck('runtime-tests', () => {
      const res = spawnSync('npm', ['test'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
      if (res.status !== 0) {
        const output = res.stdout ?? '';
        const failed = output.split('\n').filter(line => /^(?:✖ |not ok )/.test(line.trim())).slice(-6);
        throw new Error(res.error?.message || failed.join('\n').slice(-1000) ||
          (output || res.stderr || 'Runtime test suite failed').trim().slice(-1000));
      }
      const count = name => Number(new RegExp('^(?:ℹ|#) ' + name + ' (\\d+)\\s*$', 'm').exec(res.stdout)?.[1] ?? NaN);
      const passed = count('pass'), skipped = count('skipped');
      if (!Number.isSafeInteger(passed) || !Number.isSafeInteger(skipped)) throw new Error('Test counts were not found.');
      return { passed, skipped };
    }));
  }

  if (opts.withBrowser) {
    checks.push(runCheck('flagship-browser', () => {
      if (!opts.browserDriver || !opts.browserOutput) {
        throw new Error('Provide --browser-driver <directory> and --browser-output <directory> for this check.');
      }
      const res = spawnSync(process.execPath, ['scripts/check-flagships-browser.mjs', process.cwd(),
        opts.browserOutput, opts.browserDriver], { encoding: 'utf8', timeout: 120_000 });
      if (res.status !== 0) {
        throw new Error(res.error?.message || (res.stderr || res.stdout || 'Browser check failed').trim().slice(-1500));
      }
      const lines = res.stdout.trim().split('\n');
      const browser = lines.find(line => line.startsWith('Chromium:'))?.slice('Chromium:'.length).trim();
      const scenarios = ['desktop', 'phone'].flatMap(mode =>
        ['Northline', 'Facilities'].map(app => mode + ' ' + app + ':'));
      if (!browser || scenarios.some(scenario => !lines.some(line => line.startsWith(scenario)))) {
        throw new Error('The browser run did not report all four flagship scenarios.');
      }
      return { browser, scenarios: scenarios.length };
    }));
  }

  const ok = checks.every(check => check.ok);
  const evidence = {
    commit: readGitCommit(),
    nodeVersion: process.version,
    platform: process.platform + '/' + process.arch,
    timestamp: new Date().toISOString(),
    ok,
    checks
  };

  if (opts.output) {
    writeFileSync(resolve(opts.output), JSON.stringify(evidence, null, 2) + '\n', 'utf8');
  }
  return evidence;
}

if (import.meta.url === 'file://' + process.argv[1] || process.argv[1]?.endsWith('verify-release.mjs')) {
  const report = verifyRelease(process.argv.slice(2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
}
