import { maxBlueprintBytes } from './validation.mjs';

const responseLimit = 512 * 1024;
const requestLimit = 512 * 1024;
const outputLimit = maxBlueprintBytes + 4096;
const instruction = 'Read the supplied Sintheto authoring request. Follow its instructions and return one JSON object matching its responseContract.';
const providerError = () => new Error('Model provider request did not complete successfully.');

function settings(models, timeoutMs) {
  if (!Array.isArray(models) || !models.length || models.length > 32 ||
      [...models].some(model => typeof model !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,99}$/.test(model)) ||
      new Set(models).size !== models.length) throw new TypeError('Provide 1 to 32 distinct model IDs from the host.');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) {
    throw new RangeError('Provider timeout must be between 1 and 120000 milliseconds.');
  }
  const allowed = new Set(models);
  function check(model) {
    if (!allowed.has(model)) throw new Error('That model is not configured by the host.');
  }
  return { models: [...allowed], check };
}

const discard = stream => { if (stream) void stream.cancel().catch(() => {}); };

async function readJson(response) {
  const length = response.headers.get('content-length');
  const media = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if (!response.ok || media !== 'application/json' || !response.body ||
      (length !== null && (!/^\d+$/.test(length) || Number(length) > responseLimit))) {
    discard(response.body);
    throw providerError();
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let raw = '';
  let finished = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) { finished = true; break; }
      bytes += value.byteLength;
      if (bytes > responseLimit) throw providerError();
      raw += decoder.decode(value, { stream: true });
    }
    return JSON.parse(raw + decoder.decode());
  } finally {
    if (!finished) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function call(url, { signal, timeoutMs, token, body }) {
  try {
    const deadline = AbortSignal.timeout(timeoutMs);
    const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
    combined.throwIfAborted();
    const headers = { accept: 'application/json' };
    if (token !== undefined) headers.authorization = 'Bearer ' + token;
    let payload;
    if (body !== undefined) {
      payload = JSON.stringify(body);
      if (Buffer.byteLength(payload) > requestLimit) throw providerError();
      headers['content-type'] = 'application/json';
    }
    const response = await fetch(url, {
      headers, redirect: 'error', method: body === undefined ? 'GET' : 'POST', body: payload, signal: combined
    });
    const result = await readJson(response);
    combined.throwIfAborted();
    return result;
  } catch {
    // Do not expose headers, credentials, provider bodies, or transport exceptions.
    throw providerError();
  }
}

function authoringJson(output) {
  if (typeof output !== 'string' || Buffer.byteLength(output) > outputLimit) throw providerError();
  try {
    const value = JSON.parse(output);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw providerError();
    // Studio still validates the authoring envelope and the runtime's blueprint.
    return value;
  } catch { throw providerError(); }
}

export function createOpenAIModelConnection({ apiKey, models, timeoutMs = 30_000 } = {}) {
  const approved = settings(models, timeoutMs);
  if (typeof apiKey !== 'string' || !/^[\x21-\x7e]{1,4096}$/.test(apiKey)) {
    throw new TypeError('Supply an OpenAI API key from host configuration.');
  }
  const base = 'https://api.openai.com/v1';
  return {
    label: 'OpenAI', models: approved.models,
    async test({ model, signal }) {
      approved.check(model);
      const result = await call(base + '/models/' + encodeURIComponent(model), { signal, timeoutMs, token: apiKey });
      return result?.object === 'model' && result.id === model;
    },
    async propose(request, { model, signal }) {
      approved.check(model);
      const result = await call(base + '/responses', { signal, timeoutMs, token: apiKey, body: {
        model, instructions: instruction, input: JSON.stringify(request), store: false, stream: false,
        max_output_tokens: 8192, text: { format: { type: 'json_object' } }
      } });
      if (result?.status !== 'completed' || !Array.isArray(result.output)) throw providerError();
      const messages = result.output.filter(item => item?.type !== 'reasoning');
      const message = messages[0];
      if (messages.length !== 1 || message?.type !== 'message' || message.role !== 'assistant' ||
          message.status !== 'completed' || !Array.isArray(message.content) || message.content.length !== 1 ||
          message.content[0]?.type !== 'output_text') throw providerError();
      return authoringJson(message.content[0].text);
    }
  };
}

export function createOllamaModelConnection({ models, origin = 'http://127.0.0.1:11434', timeoutMs = 30_000 } = {}) {
  const approved = settings(models, timeoutMs);
  // Only support numeric loopback addresses and a bare origin; never follow a redirect.
  if (typeof origin !== 'string' || !/^https?:\/\/(?:127\.0\.0\.1|\[::1\])(?::\d{1,5})?\/?$/.test(origin)) {
    throw new TypeError('Ollama origin must be a numeric loopback HTTP(S) origin.');
  }
  let base;
  try { base = new URL(origin).origin; }
  catch { throw new TypeError('Ollama origin must be a valid loopback HTTP(S) origin.'); }
  return {
    label: 'Ollama (loopback)', models: approved.models,
    async test({ model, signal }) {
      approved.check(model);
      const result = await call(base + '/api/tags', { signal, timeoutMs });
      return Array.isArray(result?.models) && result.models.some(entry => entry?.model === model || entry?.name === model);
    },
    async propose(request, { model, signal }) {
      approved.check(model);
      const result = await call(base + '/api/chat', { signal, timeoutMs, body: {
        model, stream: false, format: 'json', options: { num_predict: 8192 },
        messages: [{ role: 'system', content: instruction }, { role: 'user', content: JSON.stringify(request) }]
      } });
      if (result?.done !== true || result.done_reason !== 'stop' || result.message?.role !== 'assistant' ||
          result.message.tool_calls?.length) throw providerError();
      return authoringJson(result.message.content);
    }
  };
}
