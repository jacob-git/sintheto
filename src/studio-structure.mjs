import { appPages, studioPath } from './application.mjs';
import { validateTranslations } from './localization.mjs';
import { esc } from './render.mjs';
import { lightPalette, sinthetoMark, uiFont } from './ui-design.mjs';
import { tokenCss } from './theme.mjs';
import { assertBlueprintSize, text } from './validation.mjs';
import { workflowFields } from './workflow-fields.mjs';
import { workflowComparisonLabels as operatorLabels } from './workflow-rules.mjs';

export const structurePath = studioPath + '/structure';
const sections = {
  pages: 'Pages and navigation', forms: 'Forms and fields', data: 'Data and views', workflow: 'Workflow', translations: 'Translations'
};
export const structureSection = value => Object.hasOwn(sections, value) ? value : 'pages';

function* declaredBlocks(blocks, prefix) {
  for (const [i, block] of blocks.entries()) {
    const key = prefix + '.' + i;
    yield [key, block];
    if (block.type === 'layout') yield* declaredBlocks(block.blocks, key);
  }
}

function structure(app) {
  const pages = appPages(app);
  const blocks = pages.flatMap(page => [...declaredBlocks(page.blocks, page.id)]
    .map(([key, block]) => ({ key, block, page })));
  const entities = app.entities ?? [];
  const workflows = blocks.filter(entry => entry.block.type === 'workflow');
  return { app, pages, blocks, entities, workflows };
}

function numericRules(events) {
  const rules = [];
  function visit(actions, path) {
    for (const [i, action] of actions.entries()) {
      const at = path + '.' + i;
      if (action.when && Object.hasOwn(operatorLabels, action.when.op)) rules.push([at, action.when]);
      if (action.then) visit(action.then, at + '.then');
      if (action.else) visit(action.else, at + '.else');
    }
  }
  for (const [event, actions] of Object.entries(events ?? {})) visit(actions, event);
  return rules;
}

function newId(label, existing, fallback) {
  const base = label.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+/, '').slice(0, 48).replace(/-+$/, '') || fallback;
  const used = new Set(existing);
  for (let i = 1; ; i++) {
    const suffix = i === 1 ? '' : '-' + i;
    const candidate = base.slice(0, 48 - suffix.length) + suffix;
    if (!used.has(candidate)) return candidate;
  }
}

function viewSource({ block, page }, entities, workflows) {
  if (block.type === 'browse-detail') return { view: block.list, fields: entities.find(item => item.id === block.entity).fields };
  if (block.type === 'entity-list') return { view: block, fields: entities.find(item => item.id === block.entity).fields };
  if (['records', 'record'].includes(block.type)) {
    return { view: block, fields: workflowFields(workflows.find(item => item.block.id === (block.source ?? page.recordSource))?.block) };
  }
  return null;
}

export function editStructure(app, form) {
  const { pages, blocks, entities, workflows } = structure(app);
  const value = key => form.get(key)?.trim();
  const label = (key, title, limit) => {
    const input = value(key);
    text(input, title, limit);
    return input;
  };
  const find = (items, key, kind, identify = item => item.id) => {
    const match = items.find(item => identify(item) === value(key));
    if (!match) throw new Error('Choose a ' + kind + ' from the current draft.');
    return match;
  };
  const entry = (...types) => find(blocks.filter(item => types.includes(item.block.type)), 'block', 'component', item => item.key);
  const command = value('command');
  switch (command) {
    case 'add-page': {
      const title = label('title', 'Page title');
      const body = label('body', 'Page text', 4000);
      const id = newId(title, pages.map(page => page.id), 'new-page');
      app.pages = [...pages, { id, title, blocks: [{ type: 'text', heading: title, body }] }];
      delete app.blocks;
      return 'Added page ' + title;
    }
    case 'rename-page': {
      const page = find(pages, 'page', 'page');
      const title = label('title', 'Page title');
      if (app.pages) page.title = title;
      else app.title = title;
      return 'Updated page title';
    }
    case 'move-page': {
      const page = find(pages.filter(page => !page.recordSource), 'page', 'navigation page');
      const navigation = pages.filter(page => !page.recordSource);
      const step = value('direction');
      const neighbor = navigation[navigation.indexOf(page) + (step === 'up' ? -1 : step === 'down' ? 1 : 0)];
      if (!neighbor || neighbor === page) throw new Error('Choose an available move in the navigation list.');
      const from = pages.indexOf(page);
      const to = pages.indexOf(neighbor);
      [pages[from], pages[to]] = [neighbor, page];
      return 'Moved ' + page.title + ' in navigation';
    }
    case 'edit-link': {
      const { block } = entry('operations-overview');
      const link = find(block.links, 'link', 'shortcut', item => String(block.links.indexOf(item)));
      link.page = find(pages.filter(page => !page.recordSource), 'destination', 'destination').id;
      link.label = label('label', 'Link label');
      return 'Updated overview shortcut';
    }
    case 'edit-content': {
      const { block } = entry('text', 'content-page', 'operations-overview');
      block.heading = label('heading', 'Content heading');
      block.body = label('body', 'Page text', block.type === 'operations-overview' ? 1000 : 4000);
      return 'Updated page content';
    }
    case 'edit-form': {
      const { block } = entry('workflow', 'workflow-intake', 'entity-form', 'form');
      block.heading = label('heading', 'Form heading');
      if (block.type === 'workflow') block.fieldLabel = label('fieldLabel', 'Request title label');
      return 'Updated form labels';
    }
    case 'add-field':
    case 'edit-field': {
      const isEntity = form.has('entity');
      const owner = isEntity ? find(entities, 'entity', 'record type') : entry('workflow').block;
      const fields = isEntity ? owner.fields : workflowFields(owner);
      if (command === 'edit-field') {
        const selected = find(fields, 'field', 'field');
        selected.label = label('label', 'Field label');
        return 'Renamed field ' + selected.label;
      }
      const type = value('type');
      const properties = { text: 'textFields', number: 'numberFields', reference: 'referenceFields' };
      if (!Object.hasOwn(properties, type)) throw new Error('Choose a field type from the form.');
      const fieldLabel = label('label', 'Field label');
      const field = { id: newId(fieldLabel, [...fields.map(field => field.id), 'text', 'current', 'next', 'approved', 'decision', 'decision-reason'], 'field'),
        label: fieldLabel, ...(isEntity ? { type } : {}) };
      if (type === 'reference') field.target = find(entities, 'target', 'record type to link').id;
      if (form.has('required') && type !== 'reference') field.required = true;
      (isEntity ? fields : owner[properties[type]] ??= []).push(field);
      return 'Added field ' + fieldLabel;
    }
    case 'edit-view': {
      const target = entry('records', 'record', 'entity-list', 'browse-detail');
      const { view, fields } = viewSource(target, entities, workflows);
      const columns = form.getAll('column');
      if (new Set(columns).size !== columns.length || columns.some(id => !fields.some(field => field.id === id))) {
        throw new Error('Choose columns from the fields in this view.');
      }
      const requiresColumns = ['entity-list', 'browse-detail'].includes(target.block.type);
      if (requiresColumns && !columns.length) throw new Error('Choose at least one visible field for this list.');
      view.heading = label('heading', 'View heading');
      if (columns.length) view.columns = columns;
      else delete view.columns;
      return 'Updated view ' + view.heading;
    }
    case 'add-state': {
      const { block } = entry('workflow');
      const name = label('label', 'Status name');
      block.states.push({ id: newId(name, block.states.map(state => state.id), 'status'), label: name });
      return 'Added status ' + name;
    }
    case 'edit-state': {
      const { block } = entry('workflow');
      const state = find(block.states, 'state', 'status');
      state.label = label('label', 'Status name');
      const next = form.getAll('next');
      if (next.length) state.next = next;
      else delete state.next;
      return 'Updated status ' + state.label;
    }
    case 'edit-rule': {
      const { block } = entry('workflow');
      const [, condition] = find(numericRules(block.events), 'rule', 'rule', ([key]) => key);
      const op = value('operator');
      const raw = label('threshold', 'Comparison value', 50);
      if (!Object.hasOwn(operatorLabels, op) || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw) || !Number.isFinite(Number(raw))) {
        throw new Error('Enter a finite number and choose a comparison.');
      }
      condition.op = op;
      condition.value = Number(raw);
      return 'Updated numeric workflow rule';
    }
    case 'edit-action':
    case 'add-action': {
      const { block } = entry('workflow');
      const name = label('label', 'Action label');
      const actions = block.decisionActions ??= [];
      let action;
      if (command === 'edit-action') action = find(actions, 'actionId', 'decision action');
      else {
        const [from, to] = (value('transition') ?? '').split(':');
        if (!block.states.find(state => state.id === from)?.next?.includes(to)) {
          throw new Error('Choose a declared transition.');
        }
        action = { id: newId(name, actions.map(item => item.id), 'decision'), from, to };
        actions.push(action);
      }
      action.label = name;
      const reason = value('reason');
      if (reason) action.reasonLabel = label('reason', 'Reason prompt');
      else delete action.reasonLabel;
      return 'Updated decision action ' + name;
    }
    case 'add-locale': {
      const locale = label('locale', 'Locale code', 32);
      const sourceText = label('key', 'Source text', 4000);
      const translatedText = label('value', 'Translated text', 4000);
      const existing = app.translations ?? {};
      if (Object.keys(existing).some(item => item.toLowerCase() === locale.toLowerCase())) {
        throw new Error('Locale ' + locale + ' is already configured.');
      }
      const nextTranslations = structuredClone(existing);
      nextTranslations[locale] = { [sourceText]: translatedText };
      validateTranslations(nextTranslations);
      assertBlueprintSize({ ...app, translations: nextTranslations });
      app.translations = nextTranslations;
      return 'Added translation locale ' + locale;
    }
    case 'set-translation': {
      const existing = app.translations ?? {};
      const locale = find(Object.keys(existing), 'locale', 'locale', item => item);
      const sourceText = label('key', 'Source text', 4000);
      const translatedText = label('value', 'Translated text', 4000);
      const nextTranslations = structuredClone(existing);
      nextTranslations[locale] = { ...nextTranslations[locale], [sourceText]: translatedText };
      validateTranslations(nextTranslations);
      assertBlueprintSize({ ...app, translations: nextTranslations });
      app.translations = nextTranslations;
      return 'Saved translation in ' + locale;
    }
    case 'remove-translation': {
      const existing = app.translations ?? {};
      const locale = find(Object.keys(existing), 'locale', 'locale', item => item);
      const sourceText = form.get('key')?.trim();
      if (!sourceText || !Object.hasOwn(existing[locale], sourceText)) {
        throw new Error('Choose a translation entry from this locale.');
      }
      const nextTranslations = structuredClone(existing);
      delete nextTranslations[locale][sourceText];
      if (!Object.keys(nextTranslations[locale]).length) delete nextTranslations[locale];
      if (Object.keys(nextTranslations).length) app.translations = nextTranslations;
      else delete app.translations;
      return 'Removed translation from ' + locale;
    }
    default: throw new Error('Choose a change from the editor.');
  }
}

const input = (title, name, value = '', attrs = 'maxlength="200" required') => '<label>' + esc(title) +
  '<input name="' + name + '" value="' + esc(value) + '" ' + attrs + '></label>';
const pageText = (value = '', max = 4000) => '<label>Page text<textarea name="body" maxlength="' + max +
  '" rows="4" required>' + esc(value) + '</textarea></label>';
const option = (value, title, selected) => '<option value="' + esc(value) + '"' +
  (value === selected ? ' selected' : '') + '>' + esc(title) + '</option>';
const select = (title, name, choices, selected) => '<label>' + esc(title) + '<select name="' + name + '">' +
  choices.map(([value, label]) => option(value, label, selected)).join('') + '</select></label>';
const tick = (title, name, value, checked) => '<label class="tick"><input type="checkbox" name="' + name + '" value="' +
  esc(value) + '"' + (checked ? ' checked' : '') + '> ' + esc(title) + '</label>';
const disclosure = (title, body, subtitle, open) => '<details' + (open ? ' open' : '') + '><summary><strong>' + esc(title) + '</strong>' +
  (subtitle ? ' <span>' + esc(subtitle) + '</span>' : '') + '</summary><div class="details">' + body + '</div></details>';
const note = message => '<p class="note">' + esc(message) + '</p>';

function renderPages({ pages, blocks }, form, disclosure) {
  const navigation = pages.filter(page => !page.recordSource);
  return '<section><h2>Page order</h2>' + note('Regular pages appear in this order in the app navigation.') +
    '<ol class="page-list">' + navigation.map((page, i) => '<li>' +
      '<div><strong>' + esc(page.title) + '</strong><small>' + esc(page.id === 'home' ? 'Home' : '/' + page.id) + '</small></div>' +
      '<div class="row">' +
      (i ? form('move-page', { page: page.id, direction: 'up' }, '', 'Move up', 'Move ' + page.title + ' up') : '') +
      (i < navigation.length - 1 ? form('move-page', { page: page.id, direction: 'down' }, '', 'Move down', 'Move ' + page.title + ' down') : '') +
      '</div></li>').join('') + '</ol>' +
    pages.map(page => disclosure(page.title, form('rename-page', { page: page.id },
      input('Page title', 'title', page.title), 'Rename page') +
      blocks.filter(entry => entry.page === page && ['text', 'operations-overview', 'content-page'].includes(entry.block.type))
        .map(({ key, block }) => disclosure(block.heading, form('edit-content', { block: key },
          input('Content heading', 'heading', block.heading) + pageText(block.body, block.type === 'operations-overview' ? 1000 : 4000),
          'Save content'))).join(''), page.recordSource ? 'Record detail page' : '')).join('') +
    '</section><section><h2>Add a page</h2>' + form('add-page', {}, input('Page title', 'title') + pageText(), 'Add page') +
    '</section>' + blocks.filter(({ block }) => block.type === 'operations-overview').map(({ key, page, block }) =>
      '<section><h2>Overview shortcuts</h2><p class="note">' + esc(page.title) + '</p>' +
      block.links.map((link, i) => disclosure(link.label, form('edit-link', { block: key, link: i },
        input('Link label', 'label', link.label) + select('Destination', 'destination', navigation.map(page => [page.id, page.title]), link.page),
        'Save shortcut'))).join('') + '</section>').join('');
}

function renderFields(fields, target, entities, form, disclosure) {
  return fields.map(field => disclosure(field.label, form('edit-field', { ...target, field: field.id },
    input('Field label', 'label', field.label), 'Rename field'), field.target ?
    'Links to ' + entities.find(entity => entity.id === field.target)?.label : field.type ?? '')).join('') +
    disclosure('Add a field', form('add-field', target, input('Field label', 'label') +
      select('Field type', 'type', [['text', 'Text'], ['number', 'Number']]) +
      tick('Required on new records', 'required', 'yes', false), 'Add field')) +
    (entities.length ? disclosure('Add a relationship', form('add-field', { ...target, type: 'reference' },
      input('Field label', 'label') + select('Link to', 'target', entities.map(entity => [entity.id, entity.label])),
      'Add relationship')) : '');
}

function renderForms({ blocks, entities }, form, disclosure) {
  const entries = blocks.filter(({ block }) => ['workflow', 'workflow-intake', 'entity-form', 'form'].includes(block.type));
  if (!entries.length) return '<section><h2>Forms</h2>' + note('This draft has no forms to edit.') + '</section>';
  return '<section><h2>Forms</h2>' + entries.map(({ key, block, page }) => disclosure(block.heading,
    form('edit-form', { block: key }, input('Form heading', 'heading', block.heading) +
      (block.type === 'workflow' ? input('Request title label', 'fieldLabel', block.fieldLabel) : ''), 'Save form') +
    (block.type === 'workflow' ? '<h3>Request fields</h3>' + renderFields(workflowFields(block), { block: key }, entities, form, disclosure) :
      note(block.type === 'workflow-intake' ? 'Edit request fields on the associated workflow form.' :
        'Edit this form’s fields in Data and views.')), page.title)).join('') + '</section>';
}

function renderData({ blocks, entities, workflows }, form, disclosure) {
  const views = blocks.map(entry => ({ ...entry, source: viewSource(entry, entities, workflows) })).filter(entry => entry.source);
  return '<section><h2>Record types</h2>' +
    (entities.length ? entities.map(entity => disclosure(entity.label, renderFields(entity.fields, { entity: entity.id }, entities, form, disclosure))).join('') :
      note('This draft has no separate record types. Workflow fields are under Forms and fields.')) +
    '</section><section><h2>Views</h2>' + (views.length ? views.map(({ key, page, source: { view, fields } }) => {
      const selected = view.columns ?? [];
      const ordered = [...selected.map(id => fields.find(field => field.id === id)), ...fields.filter(field => !selected.includes(field.id))];
      return disclosure(view.heading, form('edit-view', { block: key }, input('View heading', 'heading', view.heading) +
        (fields.length ? '<fieldset><legend>Visible fields</legend>' +
          ordered.map(field => tick(field.label, 'column', field.id, selected.includes(field.id))).join('') + '</fieldset>' : ''), 'Save view'), page.title);
    }).join('') : note('This draft has no lists, registers, or record views to edit.')) + '</section>';
}

function renderWorkflows({ workflows }, form, disclosure) {
  if (!workflows.length) return '<section><h2>Workflows</h2>' + note('This draft has no workflows to edit.') + '</section>';
  return workflows.map(({ key, block }) => {
    const states = new Map(block.states.map(state => [state.id, state.label]));
    const transitions = block.states.flatMap(state => (state.next ?? []).map(to => [state.id, to]))
      .filter(([from, to]) => !block.decisionActions?.some(action => action.from === from && action.to === to) &&
        !block.durable?.timers?.some(timer => timer.state === from && timer.next === to))
      .map(([from, to]) => [from + ':' + to, states.get(from) + ' → ' + states.get(to)]);
    const actionFields = (action = {}) => input('Action label', 'label', action.label) +
      input('Reason prompt (optional)', 'reason', action.reasonLabel, 'maxlength="200"');
    const rules = numericRules(block.events);
    return '<section><h2>' + esc(block.heading) + '</h2><h3>Statuses and transitions</h3>' +
      block.states.map(state => disclosure(state.label, form('edit-state', { block: key, state: state.id },
        input('Status name', 'label', state.label) + '<fieldset><legend>Can move to</legend>' +
        block.states.map(next => tick(next.label, 'next', next.id, state.next?.includes(next.id))).join('') +
        '</fieldset>', 'Save status'), block.initial === state.id ? 'Initial status' : '')).join('') +
      disclosure('Add a status', form('add-state', { block: key }, input('Status name', 'label'), 'Add status')) +
      '<h3>Decision actions</h3>' +
      (block.decisionActions ?? []).map(action => disclosure(action.label,
        form('edit-action', { block: key, actionId: action.id }, actionFields(action), 'Save action'),
        states.get(action.from) + ' → ' + states.get(action.to))).join('') +
      (transitions.length ? disclosure('Name a decision action', form('add-action', { block: key },
        select('Transition', 'transition', transitions) + actionFields(), 'Add action')) :
        note('Each available manual transition already has a named action, or this workflow has no manual transitions.')) +
      (rules.length ? '<h3>Numeric rules</h3>' + rules.map(([path, condition]) => {
        const field = block.numberFields.find(field => field.id === condition.field);
        return disclosure(field.label + ' ' + operatorLabels[condition.op] + ' ' + new Intl.NumberFormat('en-US', { maximumSignificantDigits: 21 }).format(condition.value),
          form('edit-rule', { block: key, rule: path }, select('Comparison', 'operator', Object.entries(operatorLabels), condition.op) +
            input('Comparison value', 'threshold', condition.value, 'type="number" step="any" required'), 'Save rule'),
          path.startsWith('created.') ? 'On submission' : 'On status change');
      }).join('') : '') + '</section>';
  }).join('');
}

function renderTranslations({ app }, form, disclosure) {
  const translations = app.translations ?? {};
  const locales = Object.entries(translations);
  return '<section><h2>Configured locales</h2>' +
    (locales.length ? locales.map(([locale, dictionary]) => {
      const entries = Object.entries(dictionary);
      return disclosure(locale, entries.map(([sourceText, translatedText]) =>
        disclosure(sourceText,
          form('set-translation', { locale },
            input('Source text', 'key', sourceText, 'maxlength="4000" required') +
            input('Translated text', 'value', translatedText, 'maxlength="4000" required'),
            'Save translation') +
          form('remove-translation', { locale, key: sourceText }, '', 'Remove entry'),
          translatedText)).join('') +
        disclosure('Add translation entry',
          form('set-translation', { locale },
            input('Source text', 'key', '', 'maxlength="4000" required') +
            input('Translated text', 'value', '', 'maxlength="4000" required'),
            'Add translation')),
        entries.length + (entries.length === 1 ? ' entry' : ' entries'));
    }).join('') : note('No additional locales configured. English labels from the blueprint are used by default.')) +
    '</section><section><h2>Add a locale</h2>' +
    form('add-locale', {},
      input('Locale tag (for example es or fr-CA)', 'locale', '', 'maxlength="32" required') +
      input('First source text', 'key', '', 'maxlength="4000" required') +
      input('Translated text', 'value', '', 'maxlength="4000" required'),
      'Add locale') + '</section>';
}

const css = `
  :root{color-scheme:light;${tokenCss(lightPalette)}}
  *{box-sizing:border-box}
  body{margin:0;color:var(--sin-text);background:var(--sin-canvas);font:1rem/1.5 ${uiFont}}
  a{color:var(--sin-accent-text);text-underline-offset:.2em}
  :focus-visible{outline:2px solid var(--sin-focus);outline-offset:3px}
  .bar{background:var(--sin-surface);border-bottom:1px solid var(--sin-border)}
  .wrap{width:min(100% - 2rem,69rem);margin-inline:auto}
  .bar .wrap{min-height:4.2rem;display:flex;justify-content:space-between;align-items:center;gap:.8rem}
  .brand{display:flex;align-items:center;gap:.6rem;font-size:1.13rem;font-weight:740;text-decoration:none;color:var(--sin-text)}
  .brand svg{width:2rem;height:2rem;flex:none}
  main{padding-block:clamp(1.35rem,4vw,3.1rem) 3rem}
  h1,h2,h3{line-height:1.15;overflow-wrap:anywhere}
  h1{font-size:clamp(2.05rem,5vw,3.6rem);letter-spacing:-.055em;margin:0}
  h2{font-size:1.25rem;letter-spacing:-.026em;margin:0 0 .75rem}
  h3{font-size:1.04rem;margin:1.25rem 0 .55rem}
  .intro{display:flex;justify-content:space-between;align-items:end;flex-wrap:wrap;gap:1rem}
  .intro p{color:var(--sin-muted);margin:.4rem 0 0}
  .row,.actions,.tabs{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem}
  .row form{margin:0}
  .actions{margin:1rem 0}
  .tabs{margin:1.3rem 0 .9rem;padding:.35rem;background:var(--sin-surface);border:1px solid var(--sin-border);border-radius:.75rem}
  .tabs a{padding:.5rem .78rem;border-radius:.45rem;text-decoration:none;font-weight:650}
  .tabs a[aria-current]{background:var(--sin-accent-surface);color:var(--sin-accent-text)}
  section{min-width:0;padding:clamp(.9rem,2.5vw,1.35rem);border:1px solid var(--sin-border);border-radius:var(--sin-radius);background:var(--sin-surface);margin-bottom:.85rem}
  .page-list{list-style:none;padding:0;margin:.4rem 0 1rem}
  .page-list li{display:flex;justify-content:space-between;gap:.7rem;align-items:center;padding:.55rem 0;border-bottom:1px solid var(--sin-border);overflow-wrap:anywhere}
  .page-list small{display:block;color:var(--sin-muted)}
  details{margin:.45rem 0;border:1px solid var(--sin-border);border-radius:.6rem}
  summary{padding:.6rem .75rem;cursor:pointer;overflow-wrap:anywhere}
  summary span{margin-inline-start:.5rem;color:var(--sin-muted);font-size:.85rem}
  .details{padding:.2rem .75rem .72rem}
  label{display:block;margin:.55rem 0;font-size:.92rem;font-weight:650}
  input:not([type=checkbox]),select,textarea{display:block;width:100%;min-width:0;margin:.25rem 0;padding:.5rem .65rem;border:1px solid var(--sin-input-border);border-radius:.45rem;background:var(--sin-surface);color:var(--sin-text);font:inherit}
  textarea{resize:vertical}
  fieldset{min-width:0;margin:.7rem 0;padding:.25rem .65rem;border:1px solid var(--sin-border);border-radius:.5rem}
  .tick{display:flex;align-items:baseline;gap:.45rem;font-weight:500}
  .tick input{margin:0;accent-color:var(--sin-accent)}
  .button,button{min-height:2.5rem;display:inline-flex;align-items:center;justify-content:center;padding:.45rem .75rem;border:1px solid var(--sin-input-border);border-radius:.5rem;background:var(--sin-surface);color:var(--sin-accent-text);font:inherit;font-size:.89rem;font-weight:670;text-decoration:none;cursor:pointer}
  .primary{background:var(--sin-accent);border-color:var(--sin-accent);color:#fff}
  button:hover,.button:hover{box-shadow:inset 0 0 0 1px currentColor}
  .note{margin:.3rem 0 .7rem;font-size:.9rem;color:var(--sin-muted)}
  .error{padding:.75rem;border:1px solid #be8869;border-radius:.6rem;background:#fff3e9;color:#662d18}
  .error p{margin:.25rem 0 .45rem;overflow-wrap:anywhere}
  form:target{outline:2px solid var(--sin-focus);outline-offset:4px;border-radius:.4rem;scroll-margin-block:1rem}
  @media(max-width:32rem){.page-list li{flex-wrap:wrap}.tabs a{padding:.45rem .55rem}.bar .wrap{min-height:3.6rem}}
`;

const controlKeys = ['page', 'direction', 'block', 'link', 'entity', 'field', 'type', 'state', 'rule', 'actionId', 'locale', 'key'];
function controlId(command, fields) {
  const identity = controlKeys.map(key => key === 'type' && fields[key] !== 'reference' ? '' : String(fields[key] ?? ''));
  return 'edit-' + Buffer.from(JSON.stringify([command, ...identity])).toString('base64url');
}

export function structurePage(app, { section, revision, notice, canUndo, error, preview, submitted }) {
  const requested = submitted && controlId(submitted.get('command'), Object.fromEntries(submitted));
  const hidden = (key, value) => '<input type="hidden" name="' + esc(key) + '" value="' + esc(value) + '">';
  const form = (command, fields, content, label, accessible = '') => '<form id="' + controlId(command, fields) +
    '" tabindex="-1" method="post" action="' + structurePath + '?section=' + section + '">' +
    hidden('revision', revision) + hidden('command', command) +
    Object.entries(fields).map(([key, value]) => hidden(key, value)).join('') + content +
    '<button type="submit"' + (accessible ? ' aria-label="' + esc(accessible) + '"' : '') + '>' + esc(label) + '</button></form>';
  const render = { pages: renderPages, forms: renderForms, data: renderData, workflow: renderWorkflows, translations: renderTranslations }[section];
  const containsControl = body => Boolean(requested && body.includes(' id="' + requested + '"'));
  const controls = render(structure(app), form, (title, body, subtitle = '') =>
    disclosure(title, body, subtitle, containsControl(body)));
  const report = error ? '<div class="error" role="alert"><p>' + esc(error.message ?? error) + '</p>' +
    (error.path ? '<p>Blueprint location <code>' + esc(error.path) + '</code></p>' : '') +
    (error.code === 'decision-transition' ? '<p>Keep the destination required by the decision action.</p>' : '') +
    (containsControl(controls) ? '<a href="#' + requested + '">Return to the control</a>' : '') + '</div>' : '';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Edit structure | ' + esc(app.title) + '</title><style>' + css + '</style></head><body>' +
    '<header class="bar"><div class="wrap"><a class="brand" href="' + studioPath + '">' + sinthetoMark +
    '<span>Sintheto Studio</span></a><a href="' + studioPath + '">Back to Studio</a></div></header><main class="wrap">' +
    '<header class="intro"><div><h1>Edit structure</h1><p>' + esc(app.title) + '</p></div><div class="row">' +
    (preview ? '<a class="button primary" href="' + preview + '">Open preview</a>' : '') +
    '<a class="button" href="' + studioPath + '/export">Export blueprint</a></div></header>' +
    '<nav class="tabs" aria-label="Blueprint sections">' + Object.entries(sections).map(([key, label]) =>
      '<a href="' + structurePath + '?section=' + key + '"' + (key === section ? ' aria-current="page"' : '') + '>' + label + '</a>').join('') +
    '</nav>' + report +
    (notice ? '<div class="actions"><span role="status">' + esc(notice) + '</span>' +
      (canUndo ? form('undo', {}, '', 'Undo last change') : '') + '</div>' : '') +
    controls + '</main></body></html>';
}
