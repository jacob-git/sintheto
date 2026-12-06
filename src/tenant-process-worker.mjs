import { once } from 'node:events';
import { createTenantServer } from './tenant.mjs';

if (!process.send) throw new Error('A tenant supervisor is required');
process.on('disconnect', () => process.exit(1));
process.on('message', message => {
  if (Number.isSafeInteger(message?.ping)) process.send({ pong: message.ping }, error => {
    if (error) process.exit(1);
  });
});

const [hostModule, root, tenantId, port] = process.argv.slice(2);
const host = await import(hostModule);
if (typeof host.default !== 'function') throw new TypeError('Tenant host module needs a default setup function');
const options = await host.default({ tenantId });
const server = createTenantServer({ ...options, root, tenantId });
const listening = once(server, 'listening');
server.listen(Number(port), '127.0.0.1');
await listening;
process.send({ port: server.address().port }, error => {
  if (error) process.exit(1);
});
