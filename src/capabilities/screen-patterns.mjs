import { esc } from '../render.mjs';
import { fail, id, list, shape, text } from '../validation.mjs';
import { entityFormCapability } from './entity-form.mjs';

export const contentPageCapability = {
  validate(block, at) {
    shape(block, ['type', 'heading', 'body', 'sections'], at);
    text(block.heading, at + '.heading'); text(block.body, at + '.body', 4000);
    if (Object.hasOwn(block, 'sections')) {
      list(block.sections, at + '.sections');
      for (const section of block.sections) {
        shape(section, ['heading', 'body'], at + '.section');
        text(section.heading, at + '.section.heading'); text(section.body, at + '.section.body', 4000);
      }
    }
  },
  render(block, { locale: { t } }) {
    const sections = (block.sections ?? []).map(section =>
      '<section><h3>' + esc(t(section.heading)) + '</h3><p>' + esc(t(section.body)) + '</p></section>'
    ).join('');
    return '<article class="content-pattern"><header><h2>' + esc(t(block.heading)) +
      '</h2><p>' + esc(t(block.body)) + '</p></header>' +
      (sections ? '<div class="content-sections">' + sections + '</div>' : '') + '</article>';
  }
};

export const formPatternCapability = {
  validate(block, at) {
    shape(block, ['type', 'id', 'heading', 'entity', 'intro', 'copyChildren'], at);
    const { intro, ...form } = block;
    if (intro !== undefined) text(intro, at + '.intro', 1000);
    entityFormCapability.validate(form, at);
  },
  validateLinks: entityFormCapability.validateLinks,
  render(block, context) {
    const intro = block.intro ? '<p class="form-pattern-intro">' + esc(context.locale.t(block.intro)) + '</p>' : '';
    return '<div class="form-pattern">' + intro + entityFormCapability.render(block, context) + '</div>';
  },
  action: entityFormCapability.action
};

function browseParts(block) {
  const { list: options, detail } = block;
  return [
    { type: 'entity-list', id: block.id, entity: block.entity, selection: block.selection, presentation: 'adaptive',
      ...options },
    { type: 'entity-detail', selection: block.selection, backLabel: 'Back to results',
      ...(options.availability ? { availability: options.availability } : {}), ...detail }
  ];
}

export const browseDetailCapability = {
  validate(block, at) {
    shape(block, ['type', 'id', 'entity', 'selection', 'list', 'detail'], at);
    id(block.id, at + '.id'); id(block.entity, at + '.entity'); id(block.selection, at + '.selection');
    shape(block.list, ['heading', 'description', 'columns', 'search', 'filters', 'sort', 'pageSize', 'compactFilters', 'availability'], at + '.list');
    shape(block.detail, ['heading', 'fields'], at + '.detail');
    if (!Object.hasOwn(block.list, 'heading') || !Object.hasOwn(block.detail, 'heading')) fail(at + ': list and detail each need a heading');
  },
  children: browseParts,
  render(block, context) {
    const [list, detail] = browseParts(block);
    const isSelected = !!context.pageState.read(block.selection).record;
    return '<div class="browse-detail-pattern" data-selection-active="' + String(isSelected) +
      '"><div class="browse-list">' + context.renderBlocks([list]) +
      '</div><div class="browse-detail-panel">' + context.renderBlocks([detail]) + '</div></div>';
  }
};
