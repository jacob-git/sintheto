import { pagePath } from '../application.mjs';
import { esc } from '../render.mjs';
import { fail, id, shape, text } from '../validation.mjs';

export const recordsCapability = {
  validate(block, at) {
    shape(block, ['type', 'heading', 'source', 'detailPage'], at);
    text(block.heading, at + '.heading');
    id(block.source, at + '.source'); id(block.detailPage, at + '.detailPage');
  },
  validateLinks(block, { pages, workflows, at }) {
    if (!workflows.has(block.source)) fail(at + ': source must refer to a workflow in this app');
    if (pages.get(block.detailPage)?.recordSource !== block.source) {
      fail(at + ': detailPage must point to a record page with the same source');
    }
  },
  render(block, { appId, readRecords }) {
    const rows = readRecords(block.source).map(record =>
      '<li><a href="' + esc(pagePath(appId, block.detailPage, record.id)) + '">' + esc(record.text) + '</a></li>'
    );
    return '<section><h2>' + esc(block.heading) + '</h2>' +
      (rows.length ? '<ul>' + rows.join('') + '</ul>' : '<p>No records yet.</p>') + '</section>';
  }
};

export const recordCapability = {
  validate(block, at) {
    shape(block, ['type', 'heading'], at);
    text(block.heading, at + '.heading');
  },
  validateLinks(block, { page, at }) {
    if (!page.recordSource) fail(at + ': a record block requires a record page');
  },
  render(block, { record }) {
    return '<section><h2>' + esc(block.heading) + '</h2><p>' + esc(record.text) + '</p><p>Status: ' +
      esc(record.state) + '</p></section>';
  }
};
