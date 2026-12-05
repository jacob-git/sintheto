const form = document.getElementById('studio-editor');
const status = document.getElementById('studio-save-status');
const recovery = document.getElementById('studio-recovery');
const reload = document.getElementById('studio-reload');
const fields = [...form.querySelectorAll('input:not([type="hidden"]), textarea, select')];
const key = 'sintheto:studio:unsaved:' + form.dataset.draft;
const values = () => Object.fromEntries(fields.map(field => [field.name, field.value]));
const differences = (before, after) => Object.fromEntries(
  fields.filter(({ name }) => before[name] !== after[name]).map(({ name }) => [name, after[name]]));

let baseline = values();
let timer;
let saving;
let stale = false;
let reviewFirst = false;

function preserve() {
  const current = values();
  const changes = differences(baseline, current);
  // A value reverted during a request may still need recovery if that request completes.
  if (saving) Object.assign(changes, differences(saving, current));
  try {
    if (Object.keys(changes).length) sessionStorage.setItem(key, JSON.stringify(changes));
    else sessionStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

function schedule() {
  clearTimeout(timer);
  if (saving || stale || reviewFirst) return;
  if (!form.matches(':valid')) {
    status.textContent = 'Complete the required fields to save your changes.';
    return;
  }
  if (!Object.keys(differences(baseline, values())).length) {
    status.textContent = status.dataset.saved;
    return;
  }
  status.textContent = 'Changes pending…';
  timer = setTimeout(save, 800);
}

async function save() {
  clearTimeout(timer);
  if (saving || stale) return;
  reviewFirst = false;
  const submitted = values();
  if (!Object.keys(differences(baseline, submitted)).length) return;
  const body = new URLSearchParams(new FormData(form));
  saving = submitted;
  status.textContent = 'Saving…';
  let saved = false;
  try {
    const response = await fetch(form.action, { method: 'POST', headers: { 'x-sintheto-autosave': '1' }, body });
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    if (!response.ok) {
      if (response.status === 409) {
        stale = true;
        form.querySelector('button[type="submit"]').disabled = true;
        const stored = preserve();
        reload.hidden = !stored;
        status.textContent = stored ? 'A newer draft is open. Reload to review the latest version and recover your edits.' :
          'A newer draft is open. Copy these edits before reopening the draft.';
        return;
      }
      status.textContent = page.getElementById('studio-error')?.textContent ?? 'Save failed. Choose Save changes to try again.';
      return;
    }
    const editor = page.getElementById(form.id);
    if (editor?.dataset.draft !== form.dataset.draft) throw new Error('The editor changed during the save.');
    const version = editor.elements.namedItem('revision').value;
    const wasOpen = document.getElementById('revision-history')?.open;
    const history = page.getElementById('revision-history');
    if (history && wasOpen) history.open = true;
    for (const id of ['studio-saved-label', 'studio-revisions', 'studio-saved-list']) {
      document.getElementById(id).replaceWith(page.getElementById(id));
    }
    for (const input of document.querySelectorAll('input[name="revision"]')) input.value = version;
    document.getElementById('studio-draft-title').textContent = page.getElementById('studio-draft-title').textContent;
    status.dataset.saved = page.getElementById(status.id).textContent;
    status.textContent = status.dataset.saved;
    reload.hidden = true;
    baseline = submitted;
    saved = true;
  } catch {
    status.textContent = 'Save could not be confirmed. Choose Save changes to retry or reload to review the saved draft.';
    reload.hidden = !preserve();
  } finally {
    saving = undefined;
    preserve();
    if (saved && Object.keys(differences(baseline, values())).length) schedule();
  }
}

function showRecovery() {
  let changes;
  try { changes = JSON.parse(sessionStorage.getItem(key)); }
  catch { return; }
  if (!changes || typeof changes !== 'object') return;
  const pending = fields.filter(({ name, value }) => typeof changes[name] === 'string' && changes[name] !== value);
  if (!pending.length) return preserve();
  const list = document.getElementById('studio-recovery-values');
  for (const field of pending) {
    const label = document.createElement('dt');
    label.textContent = field.labels[0].textContent;
    const current = document.createElement('dd');
    current.textContent = 'Saved: ' + (field.value || '(blank)');
    const recovered = document.createElement('dd');
    recovered.textContent = 'Recovered: ' + (changes[field.name] || '(blank)');
    list.append(label, current, recovered);
  }
  recovery.hidden = false;
  form.inert = true;
  status.textContent = 'Review the unsaved edits from this tab.';
  const close = () => {
    recovery.hidden = true;
    form.inert = false;
    pending[0].focus();
  };
  document.getElementById('studio-recover').addEventListener('click', () => {
    for (const field of pending) field.value = changes[field.name];
    reviewFirst = true;
    status.textContent = 'Review the recovered edits and choose Save changes to apply them.';
    close();
    preserve();
  });
  document.getElementById('studio-discard').addEventListener('click', () => {
    close();
    preserve();
    status.textContent = status.dataset.saved;
  });
}

status.dataset.saved = status.textContent;
form.addEventListener('input', () => {
  preserve();
  schedule();
});
form.addEventListener('submit', event => {
  event.preventDefault();
  save();
});
reload.addEventListener('click', () => location.reload());
showRecovery();
