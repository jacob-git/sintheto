import { randomUUID } from 'node:crypto';
import { text } from './validation.mjs';

const defaultThresholds = Object.freeze({
  errorRate5xx: 0.2,
  minRequestsForRate: 5,
  consecutiveWorkerFailures: 2,
  uncertainJobs: 1,
  failedJobs: 1
});

function sanitizeEvent(raw, timestampIso) {
  if (!raw || typeof raw !== 'object') throw new TypeError('Incident event must be an object.');
  const eventType = String(raw.type ?? raw.kind ?? 'unknown').slice(0, 80);
  const clean = {
    at: raw.at ? String(raw.at).slice(0, 40) : timestampIso,
    type: eventType,
    level: raw.level ? String(raw.level).slice(0, 16) : (eventType.includes('failed') || eventType === 'definitions.unavailable' ? 'error' : 'info')
  };
  if (raw.correlationId) clean.correlationId = String(raw.correlationId).slice(0, 64);
  if (raw.jobId) clean.jobId = String(raw.jobId).slice(0, 128);
  if (raw.releaseId) clean.releaseId = String(raw.releaseId).slice(0, 64);
  if (raw.app ?? raw.appId) clean.app = String(raw.app ?? raw.appId).slice(0, 64);
  if (raw.action) clean.action = String(raw.action).slice(0, 80);
  if (raw.method) clean.method = String(raw.method).slice(0, 16);
  if (raw.status !== undefined) clean.status = raw.status === null ? null : Number(raw.status);
  if (Number.isFinite(raw.elapsedMs ?? raw.durationMs)) clean.elapsedMs = Number(raw.elapsedMs ?? raw.durationMs);
  if (raw.code) clean.code = String(raw.code).slice(0, 64);
  if (raw.source) clean.source = String(raw.source).slice(0, 32);
  if (Number.isInteger(raw.count)) clean.count = raw.count;
  if (raw.failure) clean.failure = String(raw.failure).slice(0, 32);
  return Object.freeze(clean);
}

export function createIncidentMonitor({
  alertThresholds = {},
  maxEvents = 1000,
  onAlert = null,
  now = () => Date.now()
} = {}) {
  if (!Number.isInteger(maxEvents) || maxEvents < 10 || maxEvents > 50_000) {
    throw new RangeError('maxEvents must be an integer between 10 and 50000');
  }
  const thresholds = { ...defaultThresholds, ...alertThresholds };
  const events = [];
  const alerts = [];
  let consecutiveWorkerFailures = 0;
  let httpTotal = 0;
  let http5xx = 0;

  function openAlert({ rule, severity, correlationId = null, summary }) {
    const existing = alerts.find(alert => !alert.acknowledgedAt && alert.rule === rule && alert.correlationId === correlationId);
    if (existing) return existing;
    const alert = {
      id: randomUUID(),
      rule,
      severity,
      correlationId,
      summary,
      openedAt: new Date(now()).toISOString(),
      acknowledgedBy: null,
      acknowledgedAt: null,
      acknowledgeNote: ''
    };
    alerts.push(alert);
    if (typeof onAlert === 'function') {
      try { Promise.resolve(onAlert(Object.freeze({ ...alert }))).catch(() => {}); }
      catch { /* Alert listener errors must not disrupt caller. */ }
    }
    return alert;
  }

  return Object.freeze({
    recordEvent(rawEvent) {
      const event = sanitizeEvent(rawEvent, new Date(now()).toISOString());
      events.push(event);
      if (events.length > maxEvents) events.shift();

      if (event.type === 'definitions.unavailable' || event.type === 'release.failed') {
        openAlert({
          rule: 'deployment-failed',
          severity: 'critical',
          correlationId: event.correlationId ?? null,
          summary: 'Definition or release loading failed (' + (event.failure ?? event.code ?? event.type) + ').'
        });
      }

      if (event.type === 'workflow.worker-failed') {
        consecutiveWorkerFailures++;
        if (consecutiveWorkerFailures >= thresholds.consecutiveWorkerFailures) {
          openAlert({
            rule: 'worker-failing',
            severity: 'critical',
            correlationId: event.correlationId ?? null,
            summary: 'Workflow worker failed ' + consecutiveWorkerFailures + ' consecutive times.'
          });
        }
      } else if (event.type === 'workflow.worker-ok') {
        consecutiveWorkerFailures = 0;
      }

      if (event.type === 'delivery.failed' || event.type === 'delivery.uncertain') {
        openAlert({
          rule: 'integration-delivery-failed',
          severity: 'warning',
          correlationId: event.correlationId ?? null,
          summary: 'External delivery ' + event.type + (event.jobId ? ' for job ' + event.jobId : '') + '.'
        });
      }

      if (event.type === 'http.request') {
        httpTotal++;
        if (Number.isInteger(event.status) && event.status >= 500) http5xx++;
        if (httpTotal >= thresholds.minRequestsForRate && (http5xx / httpTotal) >= thresholds.errorRate5xx) {
          openAlert({
            rule: 'http-error-spike',
            severity: 'critical',
            correlationId: event.correlationId ?? null,
            summary: 'HTTP 5xx error rate reached ' + Math.round((http5xx / httpTotal) * 100) + '%.'
          });
        }
      }

      return event;
    },

    acknowledgeAlert(alertId, { actor = 'operator', note = '' } = {}) {
      const alert = alerts.find(entry => entry.id === alertId);
      if (!alert) throw new Error('Unknown alert ID: ' + alertId);
      text(actor, 'alert actor', 120);
      if (typeof note !== 'string' || note.length > 240) throw new Error('Alert note must be at most 240 characters.');
      alert.acknowledgedBy = actor;
      alert.acknowledgedAt = new Date(now()).toISOString();
      alert.acknowledgeNote = note.trim();
      return Object.freeze({ ...alert });
    },

    listAlerts({ openOnly = false } = {}) {
      return alerts
        .filter(alert => !openOnly || !alert.acknowledgedAt)
        .map(alert => Object.freeze({ ...alert }));
    },

    correlate(correlationId) {
      return events.filter(event => event.correlationId === correlationId);
    },

    listEvents() {
      return events.slice();
    },

    getHealth({ deliveryQueue = null, releaseHealthy = true, storageHealthy = true } = {}) {
      const queueSummary = deliveryQueue?.summarize?.() ?? null;
      const openAlerts = alerts.filter(alert => !alert.acknowledgedAt).length;
      const deliveryDegraded = Boolean(
        queueSummary &&
        ((queueSummary.failed ?? 0) >= thresholds.failedJobs ||
         (queueSummary.uncertain ?? 0) >= thresholds.uncertainJobs)
      );
      const workerDegraded = consecutiveWorkerFailures >= thresholds.consecutiveWorkerFailures;

      let status = 'healthy';
      if (!releaseHealthy || !storageHealthy) {
        status = 'unhealthy';
      } else if (workerDegraded || deliveryDegraded || openAlerts > 0) {
        status = 'degraded';
      }

      return Object.freeze({
        status,
        checkedAt: new Date(now()).toISOString(),
        openAlerts,
        signals: Object.freeze({
          storage: storageHealthy ? 'ok' : 'failed',
          release: releaseHealthy ? 'ok' : 'failed',
          worker: workerDegraded ? 'degraded' : 'ok',
          delivery: deliveryDegraded ? 'degraded' : 'ok'
        }),
        deliverySummary: queueSummary
      });
    }
  });
}
