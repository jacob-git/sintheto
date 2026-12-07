import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { appPages, walkBlocks } from './application.mjs';
import { exportCatalog } from './catalog.mjs';
import { validate } from './definition.mjs';
import { shape, text } from './validation.mjs';

const maxDefinitionBytes = 128 * 1024;
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const asJson = (value, limit, at) => {
  const raw = typeof value === 'string' ? value : JSON.stringify(value);
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > limit) throw new Error(at + ' must be bounded JSON');
  try { return JSON.parse(raw); }
  catch { throw new Error(at + ' must be plain JSON, not Markdown or source code'); }
};
function checkedDefinition(value, registry) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Draft definition must be a JSON object');
  return validate(asJson(JSON.stringify(value, null, 2), maxDefinitionBytes, 'Draft definition'), registry);
}
const instructions = [
  'Return only a JSON response matching responseContract; do not return source code or Markdown.',
  'Only use types and fields documented in catalog. Do not use runtime-only signatures.',
  'If the request needs an uninstalled capability or is ambiguous, return unsupported and explain what is missing.',
  'For edits, keep existing app, route, entity, action, and workflow state identifiers stable. Echo baseFingerprint.',
  'A draft is not a publish or a grant of permissions. Never add integrations or actions the request did not ask for.'
];

export function createAuthoringRequest({ goal, existing, registry }) {
  text(goal, 'Authoring goal', 2000);
  const base = existing === undefined ? null : checkedDefinition(existing, registry);
  return {
    protocolVersion: 1,
    goal: goal.trim(),
    mode: base ? 'edit' : 'create',
    base,
    baseFingerprint: base ? digest(base) : null,
    instructions: [...instructions],
    responseContract: {
      draft: { kind: 'draft', baseFingerprint: base ? digest(base) : null, definition: 'complete app definition object' },
      unsupported: { kind: 'unsupported', reason: 'what is missing or needs clarification' }
    },
    catalog: exportCatalog(registry)
  };
}
export class AuthoringMigrationError extends Error {
  constructor(message, { subject, before, after }) {
    super(message);
    this.subject = subject;
    this.before = before;
    this.after = after;
  }
}
function preserveEditIdentity(base, candidate, registry) {
  if (!isDeepStrictEqual(base.access, candidate.access)) throw new Error('An edit cannot change app access policy');
  if (base.id !== candidate.id) throw new Error('An edit cannot change the app ID');
  const afterEntities = new Map((candidate.entities ?? []).map(entity => [entity.id, entity]));
  for (const entity of base.entities ?? []) {
    const next = afterEntities.get(entity.id);
    if (!next) throw new AuthoringMigrationError('An edit cannot remove entity ' + entity.id + ' without migration',
      { subject: 'Entity ' + entity.id, before: 'Stored record collection', after: 'Collection removed' });
    const fields = new Map(next.fields.map(field => [field.id, field]));
    for (const field of entity.fields) {
      const nextIsCalculated = fields.has(field.id) && Object.hasOwn(fields.get(field.id), 'calculation');
      if (nextIsCalculated !== Object.hasOwn(field, 'calculation') && fields.has(field.id)) {
        throw new AuthoringMigrationError('An edit cannot switch an existing field between stored and calculated without migration', {
          subject: entity.id + '.' + field.id, before: nextIsCalculated ? 'Stored field' : 'Calculated field',
          after: nextIsCalculated ? 'Calculated field' : 'Stored field'
        });
      }
      if (fields.get(field.id)?.type !== field.type || fields.get(field.id)?.target !== field.target) {
        const nextField = fields.get(field.id);
        throw new AuthoringMigrationError('An edit cannot remove or retype existing field ' + entity.id + '.' + field.id + ' without migration', {
          subject: entity.id + '.' + field.id, before: field.type + (field.target ? ' → ' + field.target : ''),
          after: nextField ? nextField.type + (nextField.target ? ' → ' + nextField.target : '') : 'Field removed'
        });
      }
    }
  }
  const previous = appPages(base);
  const pages = new Map(appPages(candidate).map(page => [page.id, page]));
  for (const page of previous) {
    const next = pages.get(page.id);
    if (!next || next.recordSource !== page.recordSource) throw new Error('An edit cannot remove or reinterpret route ' + page.id);
    const nextBlocks = new Map([...walkBlocks(next.blocks, registry)].filter(({ capability }) => capability.action || capability.tick)
      .map(({ block }) => [block.id, block]));
    for (const { capability, block } of walkBlocks(page.blocks, registry)) {
      if (!capability.action && !capability.tick) continue;
      const after = nextBlocks.get(block.id);
      if (!after || after.type !== block.type || after.entity !== block.entity) {
        throw new Error('An edit cannot remove, move, or rebind action ' + block.id);
      }
      if (block.type === 'workflow' && !isDeepStrictEqual(block.access, after.access)) throw new Error('An edit cannot change workflow access policy');
      if (block.type === 'workflow') {
        for (const kind of ['numberFields', 'textFields', 'referenceFields']) {
          for (const field of block[kind] ?? []) {
            if (!after[kind]?.some(candidate => candidate.id === field.id && candidate.target === field.target)) {
              const affected = kind === 'referenceFields' ? 'workflow reference ' : 'workflow field ';
              const replacement = ['numberFields', 'textFields', 'referenceFields'].find(key => after[key]?.some(item => item.id === field.id));
              const label = key => ({ numberFields: 'Number', textFields: 'Text', referenceFields: 'Reference' })[key];
              const newField = replacement && after[replacement].find(item => item.id === field.id);
              throw new AuthoringMigrationError('An edit cannot remove or rebind ' + affected + field.id + ' without migration', {
                subject: block.id + '.' + field.id, before: label(kind) + (field.target ? ' → ' + field.target : ''),
                after: newField ? label(replacement) + (newField.target ? ' → ' + newField.target : '') : 'Field removed'
              });
            }
          }
        }
      }
      for (const state of block.type === 'workflow' ? block.states : []) {
        if (!after.states.some(nextState => nextState.id === state.id)) {
          throw new AuthoringMigrationError('An edit cannot remove workflow state ' + state.id + ' without migration', {
            subject: block.id + '.' + state.id, before: 'Workflow state ' + state.label, after: 'State removed'
          });
        }
      }
    }
  }
}

export function acceptAuthoringResponse({ response, existing, registry }) {
  const result = asJson(response, maxDefinitionBytes + 4096, 'Authoring response');
  if (result?.kind === 'unsupported') {
    shape(result, ['kind', 'reason'], 'Authoring refusal');
    text(result.reason, 'Reason', 1000);
    return { kind: 'unsupported', reason: result.reason };
  }
  shape(result, ['kind', 'baseFingerprint', 'definition'], 'Authoring response');
  if (result.kind !== 'draft') throw new Error('Authoring response must be draft or unsupported');
  const base = existing === undefined ? null : checkedDefinition(existing, registry);
  if (result.baseFingerprint !== (base ? digest(base) : null)) throw new Error('The draft does not match the current base definition; request a new draft');
  const definition = checkedDefinition(result.definition, registry);
  if (base) preserveEditIdentity(base, definition, registry);
  return { kind: 'draft', definition };
}

// The host supplies the model connector. The core never calls a network service or evaluates model output.
export async function authorBlueprint({ goal, existing, registry, propose = localProposal }) {
  const request = createAuthoringRequest({ goal, existing, registry });
  const snapshot = request.base ? structuredClone(request.base) : undefined;
  return acceptAuthoringResponse({ response: await propose(request), existing: snapshot, registry });
}

function slug(title) {
  const normalized = title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+/, '').slice(0, 48).replace(/-+$/, '');
  return normalized || 'draft-app';
}
function missing(reason) { return { kind: 'unsupported', reason }; }
function localProposal({ goal, base, baseFingerprint, catalog }) {
  const draft = definition => ({ kind: 'draft', baseFingerprint, definition });
  if (base) {
    const rename = /^(?:rename|retitle)(?: (?:this|the) app)? to "([^"\r\n]{1,200})"\.?$/i.exec(goal);
    if (!rename) return missing('Offline editing supports a title change: Rename this app to "New title". For other supported edits use a host authoring provider.');
    const pages = base.pages?.map(page => page.id === 'home' && page.title === base.title ? { ...page, title: rename[1] } : page);
    return draft({ ...base, title: rename[1], ...(pages ? { pages } : {}) });
  }
  const workflow = /^create (?:(?:a|an) )?approval (?:app|tracker) (?:called|named) "([^"\r\n]{1,200})"(?: (?:for|asking for) "([^"\r\n]{1,200})")?\.?$/i.exec(goal);
  const website = /^create (?:(?:a) )?(?:website|page) (?:called|named) "([^"\r\n]{1,200})" (?:with|saying) "([^"\r\n]+)"\.?$/i.exec(goal);
  if (!workflow && !website) return missing('The offline author supports an approval tracker or a content site. Try: Create an approval tracker called "Equipment Requests" for "Equipment needed". For other supported goals, use a host authoring provider.');
  const title = (workflow ?? website)[1];
  const type = workflow ? 'workflow' : 'text';
  if (!catalog.capabilities.some(capability => capability.type === type)) return missing('The target runtime does not have the ' + type + ' capability installed.');
  const blocks = workflow ? [{
    type, id: 'requests', heading: 'Requests', fieldLabel: workflow[2] ?? 'Request', initial: 'submitted',
    states: [
      { id: 'submitted', label: 'Submitted', next: ['approved', 'declined'] },
      { id: 'approved', label: 'Approved' }, { id: 'declined', label: 'Declined' }
    ]
  }] : [{ type, heading: title, body: website[2] }];
  return draft({ version: 1, id: slug(title), title, blocks });
}
