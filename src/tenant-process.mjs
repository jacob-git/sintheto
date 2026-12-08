import { fork } from 'node:child_process';
import { mkdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { id } from './validation.mjs';

const worker = new URL('./tenant-process-worker.mjs', import.meta.url);
const active = new Set();

function integer(value, label, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(label + ' must be an integer from ' + min + ' to ' + max);
  }
}

// Trusted hosts supply a module, not an app blueprint. Keep the watchdog
// outside the process that handles tenant requests and background work.
export function startTenantProcess({
  root, tenantId, hostModule, port = 0, startupMs = 10_000, heartbeatMs = 2_000, requestMs, scanMs, env = {}
}) {
  id(tenantId, 'tenant ID');
  if (typeof root !== 'string' || !root.trim()) throw new TypeError('A host-controlled tenant root is required');
  if (typeof hostModule !== 'string' || !hostModule.trim()) throw new TypeError('A trusted host module path is required');
  integer(port, 'port', 0, 65535);
  integer(startupMs, 'startupMs', 100, 120_000);
  integer(heartbeatMs, 'heartbeatMs', 100, 60_000);
  if (requestMs !== undefined) integer(requestMs, 'requestMs', 100, 120_000);
  if (scanMs !== undefined) integer(scanMs, 'scanMs', 100, 120_000);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const canonicalRoot = realpathSync(root);
  const key = join(canonicalRoot, tenantId);
  if (active.has(key)) throw new Error('A tenant process already owns this path in this supervisor');
  const child = fork(worker, [pathToFileURL(hostModule).href, canonicalRoot, tenantId, String(port), requestMs === undefined ? '' : 'request', scanMs === undefined ? '' : 'scan'], {
    execArgv: [], env, stdio: ['ignore', 'ignore', 'ignore', 'ipc']
  });
  active.add(key);

  const ready = Promise.withResolvers();
  const exited = Promise.withResolvers();
  // A host may use stop() without first waiting for ready.
  ready.promise.catch(() => {});
  let reason, address, expectedPong, sequence = 0, done = false;
  const deadlines = new Map();
  let timer = setTimeout(() => terminate('startup-timeout'), startupMs);

  function clearDeadlines() {
    for (const deadline of deadlines.values()) clearTimeout(deadline);
    deadlines.clear();
  }
  function terminate(why) {
    if (done || reason) return;
    reason = why;
    clearTimeout(timer);
    clearDeadlines();
    child.kill('SIGKILL');
  }
  function ping() {
    expectedPong = ++sequence;
    timer = setTimeout(() => terminate('heartbeat-timeout'), heartbeatMs);
    child.send({ ping: expectedPong }, error => {
      if (error) terminate('ipc-failed');
    });
  }
  function nextPing() {
    timer = setTimeout(ping, Math.max(50, Math.floor(heartbeatMs / 2)));
  }

  child.on('message', message => {
    if (done || reason) return;
    const { operation, started, finished } = message ?? {};
    if (Number.isSafeInteger(started) && started > 0 && (operation === 'request' || operation === 'scan')) {
      const ms = operation === 'request' ? requestMs : scanMs;
      if (ms === undefined || deadlines.has(started)) return;
      // The runtime admits at most 256 requests and one scan per child.
      if (deadlines.size >= 257) return terminate('ipc-failed');
      deadlines.set(started, setTimeout(() => terminate(operation + '-timeout'), ms));
    } else if (Number.isSafeInteger(finished) && deadlines.has(finished)) {
      clearTimeout(deadlines.get(finished));
      deadlines.delete(finished);
    } else if (!address && Number.isInteger(message?.port) && message.port > 0 && message.port <= 65535) {
      clearTimeout(timer);
      address = Object.freeze({ port: message.port, url: 'http://127.0.0.1:' + message.port });
      ready.resolve(address);
      nextPing();
    } else if (expectedPong !== undefined && message?.pong === expectedPong) {
      clearTimeout(timer);
      expectedPong = undefined;
      nextPing();
    }
  });
  child.on('error', () => terminate('process-error'));
  child.on('disconnect', () => terminate('ipc-closed'));
  // close follows exit (or spawn failure), so the supervisor cannot
  // replace this tenant while the original writer still owns the directory.
  child.once('close', (code, signal) => {
    done = true;
    clearTimeout(timer);
    clearDeadlines();
    active.delete(key);
    reason ??= 'process-exited';
    ready.reject(new Error('Tenant process did not start: ' + reason));
    exited.resolve(Object.freeze({ reason, code, signal }));
  });

  return Object.freeze({
    ready: ready.promise,
    exited: exited.promise,
    stop() { terminate('stopped'); return exited.promise; }
  });
}
