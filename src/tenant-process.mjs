import { fork } from 'node:child_process';
import { lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { id } from './validation.mjs';

const worker = new URL('./tenant-process-worker.mjs', import.meta.url);
const channelPattern = /^[a-zA-Z0-9._-]{1,64}$/;
const active = new Set();

function integer(value, label, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(label + ' must be an integer from ' + min + ' to ' + max);
  }
}

// Trusted hosts supply a module, not an app blueprint. Keep the watchdog
// outside the process that handles tenant requests and background work.
export function startTenantProcess({
  root, tenantId, hostModule, port = 0, startupMs = 10_000, heartbeatMs = 2_000,
  maxMemoryMb, maxHeapMb, maxCpuMs, cpuWindowMs, runtimeWorker, runtimeChannel, env = {}
}) {
  id(tenantId, 'tenant ID');
  if (typeof root !== 'string' || !root.trim()) throw new TypeError('A host-controlled tenant root is required');
  if (typeof hostModule !== 'string' || !hostModule.trim()) throw new TypeError('A trusted host module path is required');
  if (runtimeChannel !== undefined && (typeof runtimeChannel !== 'string' || !channelPattern.test(runtimeChannel))) {
    throw new TypeError('runtimeChannel must be 1 to 64 letters, digits, dots, underscores, or hyphens');
  }
  let workerTarget = worker;
  if (runtimeWorker !== undefined) {
    const workerPath = runtimeWorker instanceof URL ? fileURLToPath(runtimeWorker)
      : (typeof runtimeWorker === 'string' && runtimeWorker.trim() ? runtimeWorker : null);
    if (!workerPath) throw new TypeError('runtimeWorker must be a path string or file URL');
    const info = lstatSync(workerPath);
    if (info.isSymbolicLink() || !info.isFile()) {
      throw new TypeError('runtimeWorker must point to a regular file, not a symbolic link');
    }
    if (!/\.(?:mjs|js)$/i.test(workerPath)) {
      throw new TypeError('runtimeWorker must point to a JavaScript module');
    }
    workerTarget = workerPath;
  }
  integer(port, 'port', 0, 65535);
  integer(startupMs, 'startupMs', 100, 120_000);
  integer(heartbeatMs, 'heartbeatMs', 100, 60_000);
  if (maxMemoryMb !== undefined) integer(maxMemoryMb, 'maxMemoryMb', 32, 16_384);
  if (maxHeapMb !== undefined) integer(maxHeapMb, 'maxHeapMb', 16, 16_384);
  if (maxMemoryMb !== undefined && maxHeapMb !== undefined && maxHeapMb > maxMemoryMb) {
    throw new RangeError('maxHeapMb cannot exceed maxMemoryMb');
  }
  if (maxCpuMs !== undefined) integer(maxCpuMs, 'maxCpuMs', 50, 86_400_000);
  if (cpuWindowMs !== undefined && maxCpuMs === undefined) {
    throw new RangeError('cpuWindowMs requires maxCpuMs');
  }
  if (cpuWindowMs !== undefined) integer(cpuWindowMs, 'cpuWindowMs', 200, 3_600_000);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const canonicalRoot = realpathSync(root);
  const key = join(canonicalRoot, tenantId);
  if (active.has(key)) throw new Error('A tenant process already owns this path in this supervisor');
  const heapLimitMb = maxHeapMb ?? maxMemoryMb;
  const child = fork(workerTarget, [pathToFileURL(hostModule).href, canonicalRoot, tenantId, String(port)], {
    execArgv: heapLimitMb !== undefined ? ['--max-old-space-size=' + heapLimitMb] : [],
    env,
    stdio: ['ignore', 'ignore', 'pipe', 'ipc']
  });
  active.add(key);

  const ready = Promise.withResolvers();
  const exited = Promise.withResolvers();
  // A host may use stop() without first waiting for ready.
  ready.promise.catch(() => {});
  let reason, address, expectedPong, sequence = 0, done = false;
  let timer = setTimeout(() => terminate('startup-timeout'), startupMs);
  let stderrTail = '';
  let latestMetrics = null;
  let cpuBaselineUs;
  const cpuSamples = [];
  const memoryBytesLimit = maxMemoryMb !== undefined ? maxMemoryMb * 1024 * 1024 : Infinity;
  const cpuLimitUs = maxCpuMs !== undefined ? maxCpuMs * 1000 : Infinity;

  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', chunk => {
    stderrTail = (stderrTail + chunk).slice(-4096);
  });

  const onParentExit = () => {
    if (!done) child.kill('SIGKILL');
  };
  process.once('exit', onParentExit);

  function terminate(why) {
    if (done || reason) return;
    reason = why;
    clearTimeout(timer);
    child.kill('SIGKILL');
  }
  function evaluateMetrics(raw) {
    if (!raw || typeof raw !== 'object') return;
    const { rssBytes, heapUsedBytes, cpuUserUs, cpuSystemUs } = raw;
    if (![rssBytes, heapUsedBytes, cpuUserUs, cpuSystemUs].every(value => Number.isFinite(value) && value >= 0)) return;
    const totalCpuUs = cpuUserUs + cpuSystemUs;
    if (cpuBaselineUs === undefined) cpuBaselineUs = totalCpuUs;
    const cpuSinceReadyUs = Math.max(0, totalCpuUs - cpuBaselineUs);
    const nowMs = performance.now();
    let windowCpuUs = cpuSinceReadyUs;
    if (cpuWindowMs !== undefined) {
      const prev = cpuSamples.at(-1);
      const monotonicCpuUs = prev ? Math.max(prev.cpuUs, cpuSinceReadyUs) : cpuSinceReadyUs;
      cpuSamples.push({ at: nowMs, cpuUs: monotonicCpuUs });
      while (cpuSamples.length > 2 && nowMs - cpuSamples[1].at > cpuWindowMs) {
        cpuSamples.shift();
      }
      const oldest = cpuSamples[0];
      if (cpuSamples.length >= 2 && nowMs - oldest.at > cpuWindowMs) {
        const next = cpuSamples[1];
        const span = next.at - oldest.at;
        const cutoffAt = nowMs - cpuWindowMs;
        const ratio = span > 0 ? Math.min(1, Math.max(0, (cutoffAt - oldest.at) / span)) : 0;
        const cutoffCpuUs = oldest.cpuUs + (next.cpuUs - oldest.cpuUs) * ratio;
        windowCpuUs = Math.max(0, monotonicCpuUs - cutoffCpuUs);
      } else {
        windowCpuUs = Math.max(0, monotonicCpuUs - oldest.cpuUs);
      }
    }
    latestMetrics = Object.freeze({
      rssBytes,
      heapUsedBytes,
      cpuMs: Number((cpuSinceReadyUs / 1000).toFixed(3)),
      windowCpuMs: Number((windowCpuUs / 1000).toFixed(3)),
      updatedAt: Date.now()
    });
    if (rssBytes > memoryBytesLimit) {
      terminate('memory-limit');
      return;
    }
    if (windowCpuUs > cpuLimitUs) {
      terminate('cpu-limit');
    }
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
    if (!address && Number.isInteger(message?.port) && message.port > 0 && message.port <= 65535) {
      clearTimeout(timer);
      address = Object.freeze({
        port: message.port,
        url: 'http://127.0.0.1:' + message.port,
        runtimeVersion: typeof message.runtimeVersion === 'string' ? message.runtimeVersion : null,
        ...(runtimeChannel ? { runtimeChannel } : {})
      });
      evaluateMetrics(message.metrics);
      if (!reason) {
        ready.resolve(address);
        nextPing();
      }
    } else if (expectedPong !== undefined && message?.pong === expectedPong) {
      clearTimeout(timer);
      expectedPong = undefined;
      evaluateMetrics(message.metrics);
      if (!reason) nextPing();
    }
  });
  child.on('error', () => terminate('process-error'));
  child.on('disconnect', () => terminate('ipc-closed'));
  // close follows exit (or spawn failure), so the supervisor cannot
  // replace this tenant while the original writer still owns the directory.
  child.once('close', (code, signal) => {
    done = true;
    clearTimeout(timer);
    process.off('exit', onParentExit);
    active.delete(key);
    if ((reason === undefined || reason === 'ipc-closed') && /heap out of memory|Allocation failed/i.test(stderrTail)) {
      reason = 'memory-limit';
    }
    reason ??= 'process-exited';
    ready.reject(new Error('Tenant process did not start: ' + reason));
    exited.resolve(Object.freeze({ reason, code, signal }));
  });

  return Object.freeze({
    ready: ready.promise,
    exited: exited.promise,
    runtimeChannel: runtimeChannel ?? null,
    metrics() { return latestMetrics; },
    stop() { terminate('stopped'); return exited.promise; }
  });
}
