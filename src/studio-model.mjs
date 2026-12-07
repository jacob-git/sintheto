import { randomUUID } from 'node:crypto';
import { studioPath } from './application.mjs';
import { esc } from './render.mjs';
import { shape, text } from './validation.mjs';

export const modelSettingsPath = studioPath + '/model';
export const modelDraftPath = studioPath + '/model-draft';

export function configureStudioModel(config) {
  if (config === undefined) return null;
  shape(config, ['label', 'models', 'propose', 'test'], 'Studio model connection');
  text(config.label, 'Studio provider label', 100);
  if (!Array.isArray(config.models) || config.models.length < 1 || config.models.length > 32) {
    throw new TypeError('Provide 1 to 32 host-approved model names');
  }
  for (const model of config.models) text(model, 'Studio model name', 100);
  if (new Set(config.models).size !== config.models.length) throw new TypeError('Studio model names must be distinct');
  if (typeof config.propose !== 'function' || typeof config.test !== 'function') {
    throw new TypeError('Studio model connection requires propose and test callbacks');
  }
  const { label, propose, test } = config;
  const models = [...config.models];
  let revision = randomUUID();
  let active;
  let pending;
  let tested = '';
  let testing = false;
  function replace(model) {
    const previous = active;
    active = model === undefined ? undefined : { model, controller: new AbortController() };
    revision = randomUUID();
    pending = undefined;
    tested = '';
    previous?.controller.abort();
  }
  return {
    options: models, label,
    version: () => revision,
    selected: () => active?.model,
    status: () => tested,
    current: lease => !!lease && active === lease,
    connect(model) {
      if (!models.includes(model)) return false;
      replace(model);
      return true;
    },
    revoke: () => replace(),
    prepare(request, draftVersion) {
      if (!active) return false;
      pending = { lease: active, request, draftVersion, nonce: randomUUID(), expires: Date.now() + 10 * 60_000 };
      return true;
    },
    review(draftVersion) {
      if (pending && (pending.lease !== active || pending.draftVersion !== draftVersion || pending.expires <= Date.now())) pending = undefined;
      return pending;
    },
    take(nonce, draftVersion) {
      const item = this.review(draftVersion);
      if (!item || item.nonce !== nonce) return null;
      pending = undefined;
      return item;
    },
    propose({ request, lease }, signal) {
      return propose(request, { model: lease.model, signal });
    },
    async probe(invoke) {
      const lease = active;
      if (!lease) return 409;
      if (testing) return 409;
      testing = true;
      try {
        const result = await invoke(signal => test({ model: lease.model, signal }), lease.controller.signal);
        if (result !== true) throw new Error('Connection test failed');
        if (active !== lease) return 409;
        tested = 'Connection test passed.';
        return 200;
      } catch {
        if (active !== lease) return 409;
        tested = 'Connection test failed. Check the host credentials, model access, or service availability. Offline Studio is still available.';
        return 422;
      } finally { testing = false; }
    }
  };
}

export function modelSettingsMarkup(model, draftVersion, message, goal = '') {
  const selected = model.selected();
  const pending = model.review(draftVersion);
  const revision = '<input type="hidden" name="connectionVersion" value="' + esc(model.version()) + '">';
  const settings = '<section class="card"><h2>Connection settings</h2><dl><dt>Provider</dt><dd>' + esc(model.label) +
    '</dd><dt>Status</dt><dd>' + (selected ? 'Connected in Studio to <strong>' + esc(selected) + '</strong>' : 'Not connected') + '</dd></dl>' +
    '<p class="hint">Choose a model approved by your host. Connecting here does not send a request. The host manages credentials outside Studio.</p>' +
    '<form method="post" action="' + modelSettingsPath + '">' + revision +
    '<label for="model-choice">Model</label><select id="model-choice" name="model" required>' +
    model.options.map(name => '<option' + (name === selected ? ' selected' : '') + ' value="' + esc(name) + '">' + esc(name) + '</option>').join('') +
    '</select><button type="submit" name="command" value="connect">' + (selected ? 'Reconnect with selected model' : 'Connect model') + '</button></form>' +
    (selected ? '<p class="hint">The connection test contacts the current model through your host adapter. It does not send a goal, draft, catalog, or records.</p>' +
      '<form method="post" action="' + modelSettingsPath + '"><div class="actions">' + revision +
      '<button type="submit" name="command" value="test">Test connection</button>' +
      '<button class="secondary" type="submit" name="command" value="revoke">Revoke Studio connection</button></div></form>' : '') +
    (model.status() ? '<p role="status">' + esc(model.status()) + '</p>' : '') +
    '<p class="hint">Revoking stops new calls from this workspace. It does not revoke the provider’s API key or remove any existing draft.</p></section>';
  const prepare = selected && !pending ? '<section class="card"><h2>Prepare a model draft</h2><form method="post" action="' +
    modelSettingsPath + '">' + revision + '<input type="hidden" name="draftVersion" value="' + esc(draftVersion) +
    '"><label for="model-goal">What do you want to build?</label><textarea id="model-goal" name="goal" required maxlength="2000">' +
    esc(goal) + '</textarea><p class="hint">Use fictional information only. Preparing this review sends nothing.</p>' +
    '<button type="submit" name="command" value="prepare">Review what will be sent</button></form></section>' : '';
  const draft = pending ? '<section class="card"><h2>Review the model request</h2><p><strong>' + esc(model.label) +
    '</strong> · ' + esc(selected) + '</p><p>The JSON below is the exact authoring request passed to your host adapter, which may add service-specific transport fields. ' +
    'It includes your goal and installed capabilities. It does not include your open draft, credentials, or records.</p>' +
    '<details open><summary>Exact request JSON</summary><pre id="model-request" tabindex="0" aria-label="Exact request JSON">' + esc(JSON.stringify(pending.request, null, 2)) + '</pre></details>' +
    '<form method="post" action="' + modelDraftPath + '"><input type="hidden" name="modelReview" value="' + esc(pending.nonce) +
    '"><label class="reset-check"><input type="checkbox" name="confirm" value="yes" required> Send this exact request and replace the open draft if successful</label>' +
    '<div class="actions"><button type="submit">Send and create draft</button></div></form>' +
    '<form method="post" action="' + modelSettingsPath + '">' + revision +
    '<input type="hidden" name="modelReview" value="' + esc(pending.nonce) + '">' +
    '<button class="secondary" type="submit" name="command" value="cancel">Cancel request</button></form></section>' : '';
  return '<div class="handoff model-connection">' +
    (message ? '<p class="error" role="alert">' + esc(message) + '</p>' : '') + draft + settings + prepare + '</div>';
}
