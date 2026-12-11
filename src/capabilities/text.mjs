import { pagePath } from '../application.mjs';
import { esc } from '../render.mjs';
import { fail, id, list, shape, text } from '../validation.mjs';

export const textCapability = {
  validate(block, at) {
    shape(block, ['type', 'heading', 'body', 'links'], at);
    text(block.heading, at + '.heading');
    text(block.body, at + '.body', 4000);
    if (Object.hasOwn(block, 'links')) {
      list(block.links, at + '.links');
      if (block.links.length > 4) fail(at + ': too many links');
      for (const link of block.links) {
        shape(link, ['page', 'label'], at + '.link');
        id(link.page, at + '.link.page');
        text(link.label, at + '.link.label');
      }
    }
  },
  validateLinks(block, { pages, at }) {
    for (const [index, link] of (block.links ?? []).entries()) {
      const page = pages.get(link.page);
      if (!page || page.recordSource) {
        fail(at + ': text link requires a regular app page', {
          path: at + '.links[' + index + '].page',
          code: 'page-reference'
        });
      }
    }
  },
  render(block, { appId, appPrefix, locale: { t } }) {
    const links = (block.links ?? []).map(link =>
      '<a href="' + esc(pagePath(appId, link.page, undefined, appPrefix)) + '">' + esc(t(link.label)) + '</a>'
    ).join('');
    const actions = links ? '<div class="ops-actions">' + links + '</div>' : '';
    return '<section class="text-block"><h2>' + esc(t(block.heading)) + '</h2><p>' + esc(t(block.body)) + '</p>' + actions + '</section>';
  }
};
