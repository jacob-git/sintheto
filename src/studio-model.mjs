import { text } from './validation.mjs';

const loopbackHosts = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const safeModelPattern = /^[a-zA-Z0-9._:/-]{1,120}$/;

export const modelProviders = Object.freeze({
  'openai-compatible': Object.freeze({
    id: 'openai-compatible',
    label: 'Hosted OpenAI-compatible API',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    requiresKey: true
  }),
  gemini: Object.freeze({
    id: 'gemini',
    label: 'Hosted Gemini API',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
    requiresKey: true
  }),
  'local-ollama': Object.freeze({
    id: 'local-ollama',
    label: 'Local model endpoint (Ollama)',
    defaultBaseUrl: 'http://127.0.0.1:11434',
    defaultModel: 'llama3.2',
    requiresKey: false
  })
});

export function normalizeEndpoint(provider, rawUrl) {
  const spec = modelProviders[provider];
  if (!spec) throw new Error('Choose a supported model provider.');
  const raw = typeof rawUrl === 'string' && rawUrl.trim() ? rawUrl.trim() : spec.defaultBaseUrl;
  let parsed;
  try { parsed = new URL(raw); }
  catch { throw new Error('Enter a valid endpoint URL.'); }
  if (parsed.username || parsed.password) throw new Error('Do not embed credentials in the endpoint URL.');
  if (parsed.search || parsed.hash) throw new Error('The endpoint URL must not include a query string or fragment.');
  const isLoopback = loopbackHosts.has(parsed.hostname.toLowerCase());
  if (provider === 'local-ollama') {
    if (parsed.protocol !== 'http:' || !isLoopback) {
      throw new Error('Local model endpoints must use http:// on localhost or 127.0.0.1.');
    }
  } else if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new Error('Hosted model endpoints must use https:// (http:// is allowed only for loopback testing).');
  }
  return parsed.toString().replace(/\/+$/, '');
}

function validateModelName(rawModel, provider) {
  const spec = modelProviders[provider];
  const value = typeof rawModel === 'string' && rawModel.trim() ? rawModel.trim() : spec.defaultModel;
  text(value, 'Model name', 120);
  if (!safeModelPattern.test(value) || value.includes('..')) throw new Error('Enter a valid model name.');
  return value;
}

function stripJsonFence(content) {
  const trimmed = String(content ?? '').trim();
  const fenced = /^```(?:json)?\s*([\s\S]+?)\s*```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}

const maskKey = key => key.length >= 4 ? '••••' + key.slice(-4) : '••••';

export function createStudioModelManager({ timeoutMs = 15_000 } = {}) {
  // Credentials live only in process memory here and never serialize into drafts, blueprints, or app data.
  let current = null;
  let state = { status: 'disconnected', availableModels: [], testedAt: null, lastError: '' };

  function status() {
    const spec = current ? modelProviders[current.provider] : null;
    return Object.freeze({
      configured: Boolean(current),
      connected: state.status === 'connected',
      status: state.status,
      provider: current?.provider ?? null,
      providerLabel: spec?.label ?? null,
      baseUrl: current?.baseUrl ?? null,
      model: current?.model ?? null,
      requiresKey: spec?.requiresKey ?? false,
      keyHint: current ? (current.apiKey ? maskKey(current.apiKey) : 'None (local)') : null,
      availableModels: Object.freeze([...state.availableModels]),
      testedAt: state.testedAt,
      lastError: state.lastError
    });
  }

  function connect({ provider, baseUrl, model, apiKey } = {}) {
    const spec = modelProviders[provider];
    if (!spec) throw new Error('Choose a supported model provider.');
    const endpoint = normalizeEndpoint(provider, baseUrl);
    const modelId = validateModelName(model, provider);
    let key = '';
    if (spec.requiresKey) {
      const supplied = typeof apiKey === 'string' ? apiKey.trim() : '';
      if (supplied) {
        if (supplied.length > 500 || /[\x00-\x1f\x7f]/.test(supplied)) {
          throw new Error('Enter a valid API key without control characters.');
        }
        key = supplied;
      } else if (current && current.provider === provider && current.baseUrl === endpoint && current.apiKey) {
        key = current.apiKey;
      } else {
        throw new Error('Enter an API key for ' + spec.label + '.');
      }
    }
    current = { provider, baseUrl: endpoint, model: modelId, apiKey: key };
    state = { status: 'untested', availableModels: [], testedAt: null, lastError: '' };
    return status();
  }

  async function testConnection() {
    if (!current) throw new Error('Connect a model endpoint first.');
    const { provider, baseUrl, apiKey } = current;
    const testedAt = new Date().toISOString();
    let url;
    const headers = { accept: 'application/json' };
    if (provider === 'openai-compatible') {
      url = baseUrl + '/models';
      headers.authorization = 'Bearer ' + apiKey;
    } else if (provider === 'gemini') {
      url = baseUrl + '/models';
      headers['x-goog-api-key'] = apiKey;
    } else {
      url = baseUrl + '/api/tags';
    }
    try {
      const response = await fetch(url, { method: 'GET', headers, signal: AbortSignal.timeout(timeoutMs) });
      if (response.status === 401 || response.status === 403) {
        const message = 'The model endpoint rejected this credential (HTTP ' + response.status + '). Reconnect with a valid key.';
        state = { status: 'expired', availableModels: [], testedAt, lastError: message };
        return { ok: false, status: 'expired', message };
      }
      if (!response.ok) {
        const message = 'The model endpoint returned HTTP ' + response.status + '. Check the endpoint URL and try again.';
        state = { status: 'invalid', availableModels: [], testedAt, lastError: message };
        return { ok: false, status: 'invalid', message };
      }
      const payload = await response.json();
      const models = provider === 'openai-compatible'
        ? (payload?.data ?? []).map(entry => entry?.id).filter(Boolean).slice(0, 50)
        : provider === 'gemini'
          ? (payload?.models ?? []).map(entry => String(entry?.name ?? '').replace(/^models\//, '')).filter(Boolean).slice(0, 50)
          : (payload?.models ?? []).map(entry => entry?.name ?? entry?.model).filter(Boolean).slice(0, 50);
      state = { status: 'connected', availableModels: models, testedAt, lastError: '' };
      return { ok: true, status: 'connected', models };
    } catch (error) {
      const message = error?.name === 'TimeoutError'
        ? 'The model endpoint timed out during the connection test.'
        : 'Could not reach the configured model endpoint.';
      state = { status: 'invalid', availableModels: [], testedAt, lastError: message };
      return { ok: false, status: 'invalid', message };
    }
  }

  function revoke() {
    current = null;
    state = { status: 'revoked', availableModels: [], testedAt: null, lastError: '' };
    return status();
  }

  async function propose(request, { signal } = {}) {
    if (!current || state.status === 'revoked') {
      throw new Error('No model connection is active. Open Connect model to configure one.');
    }
    const timeout = AbortSignal.timeout(timeoutMs);
    const combinedSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const { provider, baseUrl, model, apiKey } = current;
    const systemPrompt = 'You return only plain JSON matching the responseContract in the authoring request. Do not output Markdown or source code.';
    const userPrompt = JSON.stringify(request);
    let url;
    const headers = { 'content-type': 'application/json', accept: 'application/json' };
    let body;
    if (provider === 'openai-compatible') {
      url = baseUrl + '/chat/completions';
      headers.authorization = 'Bearer ' + apiKey;
      body = {
        model, temperature: 0, response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }]
      };
    } else if (provider === 'gemini') {
      url = baseUrl + '/models/' + encodeURIComponent(model) + ':generateContent';
      headers['x-goog-api-key'] = apiKey;
      body = {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: { responseMimeType: 'application/json' }
      };
    } else {
      url = baseUrl + '/api/chat';
      body = {
        model, stream: false, format: 'json',
        messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }]
      };
    }
    let response;
    try {
      response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: combinedSignal });
    } catch (error) {
      const message = error?.name === 'TimeoutError'
        ? 'The connected model timed out before returning a draft. Try again or author offline.'
        : 'Could not reach the connected model endpoint. Check your connection or author offline.';
      state = { ...state, status: 'invalid', lastError: message };
      throw new Error(message);
    }
    if (response.status === 401 || response.status === 403) {
      const message = 'The connected model credential expired or was rejected (HTTP ' + response.status + '). Reconnect and try again.';
      state = { ...state, status: 'expired', lastError: message };
      throw new Error(message);
    }
    if (response.status === 429) {
      const message = 'The connected model rate-limited this request. Wait and try again.';
      state = { ...state, lastError: message };
      throw new Error(message);
    }
    if (!response.ok) {
      const message = 'The connected model returned HTTP ' + response.status + '. Check the model name and endpoint, then try again.';
      state = { ...state, lastError: message };
      throw new Error(message);
    }
    const payload = await response.json();
    const content = provider === 'openai-compatible'
      ? payload?.choices?.[0]?.message?.content
      : provider === 'gemini'
        ? payload?.candidates?.[0]?.content?.parts?.map(part => part?.text ?? '').join('')
        : payload?.message?.content;
    const cleaned = stripJsonFence(content);
    if (!cleaned) throw new Error('The connected model returned an empty response.');
    state = { ...state, status: 'connected', lastError: '' };
    return cleaned;
  }

  return { status, connect, testConnection, revoke, propose };
}
