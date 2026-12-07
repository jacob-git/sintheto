import { indexedContent, pagePath } from '../application.mjs';
import { esc } from '../render.mjs';
import { fail, id, list, shape, text } from '../validation.mjs';

const maxPages = 24;
const queryLimit = 100;
const normalize = value => value.normalize('NFKD').replaceAll(/\p{M}/gu, '').toLowerCase();
const words = value => normalize(value).match(/[\p{L}\p{N}]+/gu) ?? [];

function matchPage(title, content, terms) {
  const pageTitle = normalize(title);
  const parts = content.map(({ heading, body }) => {
    const h = normalize(heading), b = normalize(body);
    const score = terms.reduce((sum, term) => sum + (h.includes(term) ? 3 : b.includes(term) ? 1 : 0), 0);
    return { heading, body, h, b, score };
  });
  if (!terms.every(term => pageTitle.includes(term) || parts.some(part => part.h.includes(term) || part.b.includes(term)))) return null;
  const best = parts.reduce((a, b) => a.score >= b.score ? a : b);
  const titleScore = terms.filter(term => pageTitle.includes(term)).length * 5;
  return { heading: best.heading, body: best.body, score: best.score + titleScore };
}

function excerpt(value) {
  const compact = value.replace(/\s+/gu, ' ').trim();
  const chars = Array.from(compact);
  if (chars.length <= 200) return compact;
  const prefix = chars.slice(0, 200).join('');
  return (prefix.lastIndexOf(' ') > 160 ? prefix.slice(0, prefix.lastIndexOf(' ')) : prefix) + '…';
}

export const contentIndexCapability = {
  validate(block, at) {
    shape(block, ['type', 'id', 'heading', 'searchLabel', 'pages'], at);
    id(block.id, at + '.id');
    text(block.heading, at + '.heading');
    text(block.searchLabel, at + '.searchLabel');
    list(block.pages, at + '.pages');
    if (block.pages.length > maxPages || new Set(block.pages).size !== block.pages.length) {
      fail(at + '.pages: use at most ' + maxPages + ' distinct page IDs');
    }
    for (const key of block.pages) id(key, at + '.pages');
  },
  validateLinks(block, { pages, page, at }) {
    if (page.recordSource) fail(at + ': content indexes must be on regular pages');
    for (const [index, key] of block.pages.entries()) {
      if (key === page.id || !indexedContent(pages.get(key)).length) {
        fail(at + '.pages[' + index + ']: choose another regular page with a top-level content-page block');
      }
    }
  },
  render(block, { appId, appPrefix, pageId, query, contentDocument, locale: { t } }) {
    const param = block.id + '.q';
    const raw = (query?.get(param) ?? '').trim().slice(0, queryLimit);
    const terms = [...new Set(words(raw))].slice(0, 12);
    const route = pagePath(appId, pageId, undefined, appPrefix);
    const anchor = '#content-index-' + block.id;
    const results = [];
    for (const key of block.pages) {
      const document = contentDocument(key);
      if (!document?.content.length) continue;
      const title = t(document.title);
      const match = matchPage(title, document.content, terms);
      if (match) results.push({ title, key, ...match });
    }
    if (terms.length) results.sort((a, b) => b.score - a.score);
    const link = esc(route + anchor);
    const state = raw && (!terms.length || !results.length) ? '<p class="empty-state" role="status">' +
      esc(t('No matching pages. Try a shorter search or clear it to browse all pages.')) + '</p>' :
      '<p class="content-index-count" role="status">' + results.length + ' ' +
      esc(t(results.length === 1 ? 'page' : 'pages')) + '</p>' +
      '<ul class="content-index-cards">' + results.map(hit =>
        '<li><h3><a href="' + esc(pagePath(appId, hit.key, undefined, appPrefix)) + '">' + esc(hit.title) +
        '</a></h3><p class="content-index-topic">' + esc(hit.heading) + '</p><p>' + esc(excerpt(hit.body)) + '</p></li>').join('') + '</ul>';
    return '<section id="' + esc(anchor.slice(1)) + '" class="content-index"><h2>' + esc(t(block.heading)) +
      '</h2><form class="content-index-form" method="get" action="' + link +
      '"><label for="' + esc(param) + '">' + esc(t(block.searchLabel)) + '</label><div class="content-index-controls">' +
      '<input id="' + esc(param) + '" type="search" name="' + esc(param) + '" maxlength="' + queryLimit + '" value="' +
      esc(raw) + '"><button type="submit">' + esc(t('Search')) + '</button>' +
      (raw ? '<a href="' + link + '">' + esc(t('Clear search')) + '</a>' : '') + '</div></form>' + state + '</section>';
  }
};
