import { rememberWorkflowStep } from './workflow-history.mjs';
import { randomUUID } from 'node:crypto';
import { fail, list, shape, text } from './validation.mjs';
import { runWorkflowEvent } from './workflow-rules.mjs';

const maxDelay = 30 * 24 * 60 * 60 * 1000;
const maxHistory = 100;
const maxAutomaticTransitions = 100;
function integer(value, min, max, at) {
  if (!Number.isInteger(value) || value < min || value > max) fail(at + ' must be an integer from ' + min + ' to ' + max);
}

export function validateDurable(block, at) {
  if (!Object.hasOwn(block, 'durable')) return;
  const config = block.durable;
  const where = at + '.durable';
  shape(config, ['approvalStates', 'timers', 'onEnter'], where);
  const states = new Map(block.states.map(state => [state.id, state]));
  const approval = new Set();
  const timers = new Map();
  const effects = new Set();
  for (const key of ['approvalStates', 'timers', 'onEnter']) {
    if (Object.hasOwn(config, key)) list(config[key], where + '.' + key);
  }
  for (const approvalId of config.approvalStates ?? []) {
    if (!states.get(approvalId)?.next?.length || approval.has(approvalId)) fail(where + ': invalid or duplicate approval state');
    approval.add(approvalId);
  }
  for (const timer of config.timers ?? []) {
    shape(timer, ['state', 'delayMs', 'next'], where + '.timer');
    integer(timer.delayMs, 100, maxDelay, where + '.timer.delayMs');
    if (timers.has(timer.state) || approval.has(timer.state) || timer.state === timer.next ||
        !states.get(timer.state)?.next?.includes(timer.next)) fail(where + ': timer must follow a valid non-approval transition');
    timers.set(timer.state, timer.next);
  }
  for (const entry of timers.keys()) {
    const seen = new Set([entry]);
    for (let node = timers.get(entry); node !== undefined; node = timers.get(node)) {
      if (seen.has(node)) fail(where + ': timer cycle must include a manual step');
      seen.add(node);
    }
  }
  for (const effect of config.onEnter ?? []) {
    shape(effect, ['state', 'action', 'message', 'retry'], where + '.onEnter');
    if (effects.has(effect.state) || !states.has(effect.state) || effect.action !== 'write-receipt') {
      fail(where + ': invalid, unknown or duplicate effect');
    }
    effects.add(effect.state);
    text(effect.message, where + '.onEnter.message', 500);
    if (Object.hasOwn(effect, 'retry')) {
      shape(effect.retry, ['maxAttempts', 'delayMs'], where + '.retry');
      integer(effect.retry.maxAttempts, 1, 10, where + '.retry.maxAttempts');
      integer(effect.retry.delayMs, 100, maxDelay, where + '.retry.delayMs');
    }
  }
}

export const isApprovalState = (block, state) => !!block.durable?.approvalStates?.includes(state);
const go = (block, start, next) => block.states.find(s => s.id === start)?.next?.includes(next) ?? false;

export function enterDurableState(block, record, previousState, now) {
  if (!block.durable || previousState === record.state) return { record };
  const old = record.run;
  const timer = block.durable.timers?.find(item => item.state === record.state);
  const effect = block.durable.onEnter?.find(item => item.state === record.state);
  const jobs = [...(old?.jobs ?? [])];
  if (effect && jobs.length >= maxHistory) return { error: { status: 409, message: 'Workflow receipt history limit reached.' } };
  if (effect) jobs.push({
    id: randomUUID(), state: record.state, action: effect.action, message: effect.message,
    status: 'pending', dueAt: now, attempts: 0,
    maxAttempts: effect.retry?.maxAttempts ?? 3, delayMs: effect.retry?.delayMs ?? 1000
  });
  const run = { enteredAt: now, automaticTransitions: old?.automaticTransitions ?? 0, jobs };
  if (timer) run.timer = { state: timer.state, next: timer.next, dueAt: now + timer.delayMs, status: 'waiting' };
  return { record: { ...record, run } };
}

export function advanceDurableTimer(block, record, now, readEntity) {
  if (!record.run) return record;
  let updated = record;
  const { timer } = record.run;
  if (timer?.status === 'waiting' && now >= timer.dueAt) {
    if (record.state !== timer.state || isApprovalState(block, record.state) ||
        !go(block, record.state, timer.next) || record.run.automaticTransitions >= maxAutomaticTransitions) {
      updated = { ...record, run: { ...record.run, timer: { ...timer, status: 'blocked' } } };
    } else {
      const route = runWorkflowEvent(block, 'transitioned', { ...record, state: timer.next }, undefined, readEntity);
      const result = !route.error && route.record.state !== record.state ?
        enterDurableState(block, route.record, record.state, now) : null;
      if (result?.record) {
        updated = { ...result.record, revision: randomUUID() };
        updated.run.automaticTransitions += 1;
        rememberWorkflowStep(block, updated, { kind: 'timer', at: now, from: record.state });
      } else {
        updated = { ...record, run: { ...record.run, timer: { ...timer, status: 'blocked' } } };
      }
    }
  }
  return updated;
}

export function deliverDurableReceipts(record, now, writeReceipt) {
  if (!record.run) return record;
  let changed = false;
  const jobs = record.run.jobs.map(job => {
    if (job.status !== 'pending' || now < job.dueAt) return job;
    changed = true;
    const attempts = job.attempts + 1;
    try {
      writeReceipt({ id: job.id, recordId: record.id, state: job.state, message: job.message, createdAt: now });
      return { ...job, attempts, status: 'completed', completedAt: now };
    } catch {
      return attempts >= job.maxAttempts
        ? { ...job, attempts, status: 'failed' }
        : { ...job, attempts, dueAt: now + job.delayMs };
    }
  });
  return changed ? { ...record, run: { ...record.run, jobs } } : record;
}
