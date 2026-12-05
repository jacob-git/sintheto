const symbols = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (value) => String(value).replace(/[&<>"']/g, (x) => symbols[x]);
const css = 'body{font:1rem/1.6 system-ui,sans-serif;background:#f2f5f5;color:#172924;margin:0}main{max-width:48rem;margin:auto;padding:1.5rem}section{background:#fff;border:1px solid #ccdcda;border-radius:12px;padding:1.25rem;margin:1rem 0}a{color:#145f51}input,button{font:inherit;padding:.45rem .65rem;max-width:100%;box-sizing:border-box}input{border:1px solid #6d847d;border-radius:5px}button{margin:.25rem;border:1px solid #145f51;border-radius:5px;background:#e9f6f0;color:#103b32;cursor:pointer}li{margin:.7rem 0}form{display:flex;align-items:center;flex-wrap:wrap;gap:.35rem}h1,h2{line-height:1.2}pre{white-space:pre-wrap;overflow-wrap:anywhere}';
export function page(title, content) {
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) + '</title><style>' + css + '</style><main>' + content + '</main></html>';
}
export function index({ apps, errors }) {
  const links = [...apps.values()].map(a => '<li><a href="/' + a.id + '">' + esc(a.title) + '</a></li>').join('');
  const warnings = errors.length ? '<section><h2>Skipped definitions</h2><pre>' + esc(errors.join('\n')) + '</pre></section>' : '';
  return page('Sintheto', '<h1>Sintheto</h1><p>The blueprint is the app.</p>' +
    (links ? '<ul>' + links + '</ul>' : '<p>Add a YAML definition to the apps directory.</p>') + warnings);
}
export function render(app, recordsFor) {
  const blocks = app.blocks.map(block => {
    if (block.type === 'text') return '<section><h2>' + esc(block.heading) + '</h2><p>' + esc(block.body) + '</p></section>';
    const route = '/' + app.id + '/' + block.id;
    const rows = recordsFor(block.id).map(record => {
      const current = block.states.find(state => state.id === record.state);
      const actions = (current?.next ?? []).map(next => {
        const label = block.states.find(state => state.id === next).label;
        return '<button name="next" value="' + esc(next) + '">' + esc(label) + '</button>';
      }).join('');
      return '<li><strong>' + esc(record.text) + '</strong> <span>· ' + esc(current?.label ?? record.state) + '</span>' +
        (actions ? '<form method="post" action="' + route + '/' + esc(record.id) + '"><input type="hidden" name="current" value="' + esc(record.state) + '">' + actions + '</form>' : '') + '</li>';
    }).join('');
    return '<section><h2>' + esc(block.heading) + '</h2><form method="post" action="' + route + '">' +
      '<label for="field-' + block.id + '">' + esc(block.fieldLabel) + '</label> <input id="field-' + block.id +
      '" name="text" required maxlength="200"> <button type="submit">Submit</button></form>' +
      (rows ? '<ul>' + rows + '</ul>' : '<p>No records yet.</p>') + '</section>';
  }).join('');
  return page(app.title, '<nav><a href="/">All apps</a></nav><h1>' + esc(app.title) + '</h1>' + blocks);
}
