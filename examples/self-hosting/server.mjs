import { realpath } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';

async function loadSintheto() {
  try {
    return await import('@pallattu/sintheto');
  } catch (error) {
    if (error.code !== 'ERR_MODULE_NOT_FOUND' && error.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') {
      throw error;
    }
    return await import(new URL('../../src/index.mjs', import.meta.url).href);
  }
}

const {
  attachAppRuntime,
  createBuiltinRegistry,
  createIncidentMonitor,
  createProductionAudit,
  fingerprint,
  releaseDefinitions
} = await loadSintheto();

const port = Number(process.env.PORT ?? 3000);
if (!Number.isSafeInteger(port) || port < 0 || port > 65535) {
  throw new RangeError('PORT must be an integer between 0 and 65535.');
}

const publicOrigin = process.env.SINTHETO_PUBLIC_ORIGIN?.trim() || undefined;
const host = process.env.HOST?.trim() || (publicOrigin ? '0.0.0.0' : '127.0.0.1');
const releaseDir = process.env.SINTHETO_RELEASE_DIR?.trim() ? resolve(process.env.SINTHETO_RELEASE_DIR.trim()) : undefined;
const appsDir = resolve(process.env.SINTHETO_APPS_DIR?.trim() || './apps');
const dataDirectory = resolve(process.env.SINTHETO_DATA_DIR?.trim() || './data/records');
const auditDirectory = resolve(process.env.SINTHETO_AUDIT_DIR?.trim() || './data/audit');
const strictPin = ['1', 'true'].includes((process.env.SINTHETO_STRICT_PIN ?? '').toLowerCase());

const registry = createBuiltinRegistry();
const monitor = createIncidentMonitor({
  onAlert(alert) {
    console.error(JSON.stringify({ type: 'sintheto.alert', ...alert }));
  }
});

let getDefinitions;
if (releaseDir) {
  const canonicalData = await realpath(dataDirectory).catch(error => {
    if (error.code === 'ENOENT') return dataDirectory;
    throw error;
  });
  const recordStore = fingerprint(canonicalData);
  getDefinitions = releaseDefinitions({ directory: releaseDir, registry, recordStore, strictPin });
  await getDefinitions();
}

const audit = createProductionAudit({ directory: auditDirectory });
const writeAudit = event => audit.record({
  eventType: event.type ?? 'action.completed',
  actor: event.actor ?? 'system',
  appId: event.app ?? null,
  releaseId: event.release ?? null,
  definitionHash: event.definition ?? null,
  action: event.action ?? null,
  correlationId: event.correlationId ?? null
});
const server = createServer();
const handleAppRequest = attachAppRuntime(server, {
  directory: releaseDir ? undefined : appsDir,
  dataDirectory,
  registry,
  publicOrigin,
  getDefinitions,
  writeAudit,
  onDiagnostic(event) {
    monitor.record(event);
  }
});

server.on('request', (req, res) => {
  if (req.method === 'GET' && req.url === '/healthz') {
    const health = monitor.getHealth();
    const status = health.status === 'unhealthy' ? 503 : 200;
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store'
    });
    res.end(JSON.stringify(health));
    return;
  }
  handleAppRequest(req, res);
});

const shutdown = signal => {
  console.log('Sintheto host received ' + signal + ', shutting down.');
  server.close(error => {
    if (error) {
      console.error('Sintheto host close error:', error.message);
      process.exit(1);
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

server.once('error', error => {
  console.error('Sintheto host failed:', error.message);
  process.exit(1);
});

server.listen(port, host, () => {
  console.log('Sintheto listening on http://' + host + ':' + server.address().port +
    (publicOrigin ? ' (publicOrigin: ' + publicOrigin + ')' : ''));
});
