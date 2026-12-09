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

const { connectorError, defineConnector, invokeConnectorAsync } = await loadSintheto();

function parseRetryAfterMs(headerValue) {
  if (!headerValue) return 1000;
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.max(50, Math.round(seconds * 1000));
  const at = Date.parse(headerValue);
  if (Number.isFinite(at)) return Math.max(50, at - Date.now());
  return 1000;
}

export function createWebhookErpPack({ connectionStore, scope, fetchImpl = fetch } = {}) {
  if (!connectionStore || typeof connectionStore.resolveForExecution !== 'function') {
    throw new TypeError('connectionStore with resolveForExecution is required.');
  }
  if (!scope || typeof scope !== 'object') {
    throw new TypeError('Connection scope object is required.');
  }

  const connector = defineConnector('erp-webhook', {
    permissions: ['erp:read', 'erp:write'],
    operations: {
      'create-order': {
        mode: 'write',
        timeoutMs: 5000,
        requiredPermissions: ['erp:write'],
        input: {
          ref: { type: 'text' },
          supplier: { type: 'text' },
          'cost-center': { type: 'text' },
          'amount-cents': { type: 'number' },
          'idempotency-key': { type: 'text', required: false }
        },
        result: {
          'external-id': 'text',
          status: 'text'
        },
        async run(input, { signal, connection }) {
          const active = connection ?? connectionStore.resolveForExecution(scope);
          const idempotencyKey = input['idempotency-key'] ?? input.ref;
          let response;
          try {
            response = await fetchImpl(active.endpoint + '/orders', {
              method: 'POST',
              headers: {
                ...active.headers,
                'content-type': 'application/json',
                accept: 'application/json',
                'idempotency-key': idempotencyKey
              },
              body: JSON.stringify({
                ref: input.ref,
                supplier: input.supplier,
                costCenter: input['cost-center'],
                amountCents: input['amount-cents']
              }),
              signal
            });
          } catch (error) {
            if (signal?.aborted && error?.name === 'AbortError') {
              throw connectorError('temporary-failure', 'External ERP request timed out after dispatch.', {
                code: 'timeout',
                uncertain: true
              });
            }
            throw connectorError('temporary-failure', 'Network connection dropped while creating ERP order.', {
              code: 'network-interrupted',
              uncertain: true
            });
          }

          if (response.status === 401 || response.status === 403) {
            await response.arrayBuffer().catch(() => {});
            const probeResult = await connectionStore.testConnection(scope, {
              probe: async () => ({ status: response.status })
            });
            throw connectorError('permission-denied', probeResult.guidance, {
              code: 'connection-expired',
              status: response.status
            });
          }

          if (response.status === 429) {
            const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'));
            await response.arrayBuffer().catch(() => {});
            throw connectorError('temporary-failure', 'ERP endpoint rate limit reached (HTTP 429).', {
              code: 'rate-limited',
              status: 429,
              retryable: true,
              retryAfterMs
            });
          }

          if (response.status >= 500) {
            await response.arrayBuffer().catch(() => {});
            throw connectorError('temporary-failure', 'ERP endpoint returned HTTP ' + response.status + '.', {
              code: 'upstream-' + response.status,
              status: response.status,
              retryable: true
            });
          }

          if (!response.ok) {
            await response.arrayBuffer().catch(() => {});
            throw connectorError('permanent-failure', 'ERP rejected order with HTTP ' + response.status + '.', {
              code: 'rejected-' + response.status,
              status: response.status,
              retryable: false
            });
          }

          const payload = await response.json();
          return {
            'external-id': String(payload.externalId ?? ''),
            status: String(payload.status ?? 'created')
          };
        }
      },

      'list-orders': {
        mode: 'read',
        timeoutMs: 5000,
        maxRows: 100,
        requiredPermissions: ['erp:read'],
        input: {
          limit: { type: 'number', required: false }
        },
        rows: {
          'external-id': 'text',
          ref: 'text',
          supplier: 'text',
          status: 'text'
        },
        async run(input, { signal, connection }) {
          const active = connection ?? connectionStore.resolveForExecution(scope);
          const query = Number.isFinite(input.limit) ? '?limit=' + encodeURIComponent(String(input.limit)) : '';
          let response;
          try {
            response = await fetchImpl(active.endpoint + '/orders' + query, {
              method: 'GET',
              headers: {
                ...active.headers,
                accept: 'application/json'
              },
              signal
            });
          } catch {
            throw connectorError('temporary-failure', 'Network error while reading ERP orders.', {
              code: 'network-error',
              retryable: true
            });
          }

          if (response.status === 401 || response.status === 403) {
            await response.arrayBuffer().catch(() => {});
            const probeResult = await connectionStore.testConnection(scope, {
              probe: async () => ({ status: response.status })
            });
            throw connectorError('permission-denied', probeResult.guidance, {
              code: 'connection-expired',
              status: response.status
            });
          }

          if (!response.ok) {
            await response.arrayBuffer().catch(() => {});
            const kind = response.status === 429 || response.status >= 500 ? 'temporary-failure' : 'permanent-failure';
            throw connectorError(kind, 'ERP list-orders returned HTTP ' + response.status + '.', {
              status: response.status,
              ...(response.status === 429 ? { retryAfterMs: parseRetryAfterMs(response.headers.get('retry-after')) } : {})
            });
          }

          const payload = await response.json();
          const list = Array.isArray(payload.orders) ? payload.orders : [];
          return list.map(row => ({
            'external-id': String(row['external-id'] ?? row.externalId ?? ''),
            ref: String(row.ref ?? ''),
            supplier: String(row.supplier ?? ''),
            status: String(row.status ?? '')
          }));
        }
      }
    }
  });

  return Object.freeze({
    id: 'erp-webhook-pack',
    version: '1.0.0',
    permissions: connector.permissions,
    connectors: { [connector.name]: connector }
  });
}

export async function dispatchApprovedOrder({
  deliveryQueue,
  pack,
  connectionStore,
  scope,
  appId = 'northline',
  revision = '1',
  recordId,
  order,
  permissions = ['erp:read', 'erp:write'],
  idempotentProvider = true
}) {
  const { job, duplicate } = deliveryQueue.enqueue({
    idempotencyKey: [appId, revision, recordId, 'erp-webhook.create-order'].join(':'),
    appId,
    revision,
    recordId,
    connector: 'erp-webhook',
    operation: 'create-order',
    connectionScope: scope,
    input: {
      ref: recordId,
      supplier: order.supplier,
      'cost-center': order.costCenter,
      'amount-cents': order.amountCents
    },
    idempotentProvider
  });

  const operation = pack.connectors['erp-webhook'].operations['create-order'];
  const summary = await deliveryQueue.processDue({
    execute: async queued => {
      const active = connectionStore.resolveForExecution(scope);
      const outcome = await invokeConnectorAsync(operation, {
        ...queued.input,
        'idempotency-key': queued.idempotencyKey
      }, { permissions, connection: active });
      return {
        externalId: outcome['external-id'],
        summary: 'ERP order ' + outcome['external-id'] + ' (' + outcome.status + ')'
      };
    }
  });

  return { jobId: job.jobId, duplicate, summary, job: deliveryQueue.getJob(job.jobId) };
}
