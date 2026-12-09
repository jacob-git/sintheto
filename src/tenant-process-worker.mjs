import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createTenantServer } from './tenant.mjs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

if (!process.send) throw new Error('A tenant supervisor is required');

function sampleMetrics() {
  const memory = process.memoryUsage();
  const cpu = process.cpuUsage();
  return {
    rssBytes: memory.rss,
    heapUsedBytes: memory.heapUsed,
    cpuUserUs: cpu.user,
    cpuSystemUs: cpu.system
  };
}

process.on('disconnect', () => process.exit(1));
process.on('message', message => {
  if (Number.isSafeInteger(message?.ping)) {
    process.send({ pong: message.ping, metrics: sampleMetrics() }, error => {
      if (error) process.exit(1);
    });
  }
});

const [hostModule, root, tenantId, port] = process.argv.slice(2);
const host = await import(hostModule);
if (typeof host.default !== 'function') throw new TypeError('Tenant host module needs a default setup function');
const options = await host.default({ tenantId });
const server = createTenantServer({ ...options, root, tenantId });
const listening = once(server, 'listening');
server.listen(Number(port), '127.0.0.1');
await listening;
process.send({ port: server.address().port, runtimeVersion: pkg.version, metrics: sampleMetrics() }, error => {
  if (error) process.exit(1);
});
