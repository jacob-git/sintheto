import { esc } from './render.mjs';

export function slugifyHeading(text) {
  return String(text ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-') || 'section';
}

function stripInlineSyntax(text) {
  return String(text ?? '')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/(^|[^\w*])\*([^*]+)\*(?=[^\w*]|$)/g, '$1$2')
    .replace(/\\([\\`*_{}[\]()#+\-.!|])/g, '$1')
    .trim();
}

function isBlockedHref(raw) {
  const trimmed = String(raw ?? '').trim().replace(/[\x00-\x1f\x7f]/g, '');
  if (!trimmed) return true;
  if (/^(?:javascript|data|vbscript):/i.test(trimmed)) return true;
  return false;
}

function renderInline(rawText, resolveLink) {
  const tokens = [];
  const stash = html => {
    const token = '\x00DOC_TOK_' + tokens.length + '\x00';
    tokens.push(html);
    return token;
  };

  // Extract inline code spans first so formatting characters inside code are untouched.
  let work = String(rawText ?? '').replace(/(`+)([^`]*?)\1/g, (_, _ticks, code) =>
    stash('<code>' + esc(code.trim()) + '</code>')
  );

  // Protect inline HTML escape sequences after code extraction.
  work = work.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  // Extract markdown links [label](href).
  work = work.replace(/\[([^\]]+)\]\(([^)\s]+(?:\([^)]*\)[^)\s]*)?)\)/g, (_, rawLabel, rawHref) => {
    const cleanHref = rawHref.replace(/&amp;/g, '&');
    if (isBlockedHref(cleanHref)) {
      return rawLabel;
    }
    const resolved = resolveLink(cleanHref) ?? { href: cleanHref, external: false };
    if (!resolved.href || isBlockedHref(resolved.href)) {
      return rawLabel;
    }
    const labelHtml = formatSimpleText(rawLabel);
    const attrs = resolved.external ? ' target="_blank" rel="noopener"' : '';
    return stash('<a href="' + esc(resolved.href) + '"' + attrs + '>' + labelHtml + '</a>');
  });

  work = formatSimpleText(work);

  return work.replace(/\x00DOC_TOK_(\d+)\x00/g, (_, idx) => tokens[Number(idx)] ?? '');
}

function formatSimpleText(text) {
  return String(text)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    .replace(/(^|[\s(>])\*([^*\s][^*]*?)\*(?=[\s).,;:!?<]|$)/g, '$1<em>$2</em>')
    .replace(/(^|[\s(>])_([^_\s][^_]*?)_(?=[\s).,;:!?<]|$)/g, '$1<em>$2</em>');
}

function splitTableCells(line) {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells = [];
  let current = '';
  let inCode = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '`') inCode = !inCode;
    if (ch === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i++;
      continue;
    }
    if (ch === '|' && !inCode) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

const tableSepPattern = /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*(?::?-{3,}:?\s*\|?)?\s*$|^\s*\|?\s*:?-{3,}:?\s*\|\s*:?-{3,}:?\s*\|?\s*$/;

function isTableStart(line, nextLine) {
  if (!line || !nextLine || !line.includes('|') || !nextLine.includes('|')) return false;
  if (!tableSepPattern.test(nextLine)) return false;
  return splitTableCells(line).length >= 2 && splitTableCells(nextLine).length >= 2;
}

function tableAlignments(sepLine) {
  return splitTableCells(sepLine).map(cell => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    return 'left';
  });
}

const unorderedPattern = /^(\s*)([-*+])\s+(.*)$/;
const orderedPattern = /^(\s*)(\d+)\.\s+(.*)$/;

function parseListLine(line) {
  const u = unorderedPattern.exec(line);
  if (u) return { indent: u[1].length, ordered: false, content: u[3] };
  const o = orderedPattern.exec(line);
  if (o) return { indent: o[1].length, ordered: true, content: o[3] };
  return null;
}

const alertTitles = {
  NOTE: 'Note',
  TIP: 'Tip',
  IMPORTANT: 'Important',
  WARNING: 'Warning',
  CAUTION: 'Caution'
};

export function renderMarkdown(markdown, { resolveLink = href => ({ href, external: /^https?:/i.test(href) }) } = {}) {
  const lines = String(markdown ?? '').replace(/\r\n/g, '\n').split('\n');
  const html = [];
  const headings = [];
  const usedSlugs = new Map();
  let title = null;
  let description = null;
  let i = 0;

  const uniqueSlug = text => {
    const base = slugifyHeading(text);
    const count = usedSlugs.get(base) ?? 0;
    usedSlugs.set(base, count + 1);
    return count === 0 ? base : base + '-' + (count + 1);
  };

  function renderBlocksSlice(sliceLines, topLevel = false) {
    const out = [];
    let k = 0;
    while (k < sliceLines.length) {
      const line = sliceLines[k];
      if (!line.trim()) { k++; continue; }

      // Fenced code blocks.
      const fenceMatch = /^(\s*)(`{3,}|~{3,})(.*)$/.exec(line);
      if (fenceMatch) {
        const fenceChar = fenceMatch[2][0];
        const fenceLen = fenceMatch[2].length;
        const lang = fenceMatch[3].trim();
        const codeLines = [];
        k++;
        while (k < sliceLines.length) {
          const endMatch = new RegExp('^\\s*' + fenceChar + '{' + fenceLen + ',}\\s*$');
          if (endMatch.test(sliceLines[k])) { k++; break; }
          codeLines.push(sliceLines[k]);
          k++;
        }
        const label = lang ? lang : 'text';
        out.push(
          '<div class="doc-code">' +
          '<div class="doc-code-bar"><span>' + esc(label) + '</span>' +
          '<button type="button" class="doc-copy-btn" data-copy-code hidden>Copy</button></div>' +
          '<pre tabindex="0"><code>' + esc(codeLines.join('\n')) + '</code></pre></div>'
        );
        continue;
      }

      // Headings.
      const headingMatch = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const plain = stripInlineSyntax(headingMatch[2]);
        const id = uniqueSlug(plain);
        if (topLevel && level === 1 && !title) title = plain;
        if (topLevel && (level === 2 || level === 3)) headings.push({ level, id, text: plain });
        out.push('<h' + level + ' id="' + esc(id) + '">' + renderInline(headingMatch[2], resolveLink) + '</h' + level + '>');
        k++;
        continue;
      }

      // Horizontal rules.
      if (/^\s*(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})\s*$/.test(line)) {
        out.push('<hr>');
        k++;
        continue;
      }

      // Blockquotes and GitHub alerts.
      if (/^\s*>\s?/.test(line)) {
        const quoteLines = [];
        while (k < sliceLines.length && /^\s*>\s?/.test(sliceLines[k])) {
          quoteLines.push(sliceLines[k].replace(/^\s*>\s?/, ''));
          k++;
        }
        const alertMatch = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i.exec(quoteLines[0] ?? '');
        if (alertMatch) {
          const kind = alertMatch[1].toUpperCase();
          const rest = [alertMatch[2], ...quoteLines.slice(1)].filter((v, idx) => idx > 0 || v.trim());
          out.push(
            '<blockquote class="doc-alert doc-alert-' + kind.toLowerCase() + '">' +
            '<p class="doc-alert-title">' + alertTitles[kind] + '</p>' +
            renderBlocksSlice(rest, false) +
            '</blockquote>'
          );
        } else {
          out.push('<blockquote>' + renderBlocksSlice(quoteLines, false) + '</blockquote>');
        }
        continue;
      }

      // GFM pipe tables.
      if (isTableStart(line, sliceLines[k + 1])) {
        const headerCells = splitTableCells(line);
        const alignments = tableAlignments(sliceLines[k + 1]);
        k += 2;
        const bodyRows = [];
        while (k < sliceLines.length && sliceLines[k].trim() && sliceLines[k].includes('|') && !/^\s*(?:#|>|```)/.test(sliceLines[k])) {
          bodyRows.push(splitTableCells(sliceLines[k]));
          k++;
        }
        const thead = '<thead><tr>' + headerCells.map((cell, idx) => {
          const align = alignments[idx] && alignments[idx] !== 'left' ? ' style="text-align:' + alignments[idx] + '"' : '';
          return '<th scope="col"' + align + '>' + renderInline(cell, resolveLink) + '</th>';
        }).join('') + '</tr></thead>';
        const tbody = '<tbody>' + bodyRows.map(row => '<tr>' + headerCells.map((_, idx) => {
          const align = alignments[idx] && alignments[idx] !== 'left' ? ' style="text-align:' + alignments[idx] + '"' : '';
          return '<td' + align + '>' + renderInline(row[idx] ?? '', resolveLink) + '</td>';
        }).join('') + '</tr>').join('') + '</tbody>';
        out.push('<div class="doc-table"><table>' + thead + tbody + '</table></div>');
        continue;
      }

      // Lists (unordered / ordered / task lists with nested indentation).
      const listStart = parseListLine(line);
      if (listStart) {
        const listResult = parseList(sliceLines, k, listStart.indent, listStart.ordered);
        out.push(listResult.html);
        k = listResult.nextIndex;
        continue;
      }

      // Paragraph.
      const paraLines = [];
      while (
        k < sliceLines.length &&
        sliceLines[k].trim() &&
        !/^(#{1,6}\s|```|~~~|\s*>\s?)/.test(sliceLines[k]) &&
        !/^\s*(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})\s*$/.test(sliceLines[k]) &&
        !isTableStart(sliceLines[k], sliceLines[k + 1]) &&
        !parseListLine(sliceLines[k])
      ) {
        paraLines.push(sliceLines[k].trim());
        k++;
      }
      const joined = paraLines.join(' ');
      if (topLevel && !description) {
        const plain = stripInlineSyntax(joined);
        if (plain) description = plain.length > 220 ? plain.slice(0, 217).trimEnd() + '...' : plain;
      }
      out.push('<p>' + renderInline(joined, resolveLink) + '</p>');
    }
    return out.join('\n');
  }

  function parseList(sliceLines, startIndex, baseIndent, ordered) {
    const items = [];
    let idx = startIndex;
    while (idx < sliceLines.length) {
      const parsed = parseListLine(sliceLines[idx]);
      if (!parsed || parsed.indent < baseIndent) break;
      if (parsed.indent === baseIndent && parsed.ordered !== ordered) break;

      if (parsed.indent > baseIndent) {
        if (!items.length) break;
        const nested = parseList(sliceLines, idx, parsed.indent, parsed.ordered);
        items[items.length - 1] += nested.html;
        idx = nested.nextIndex;
        continue;
      }

      const contentParts = [parsed.content];
      idx++;
      while (idx < sliceLines.length) {
        const nextLine = sliceLines[idx];
        if (!nextLine.trim()) {
          const ahead = parseListLine(sliceLines[idx + 1] ?? '');
          if (ahead && ahead.indent >= baseIndent) { idx++; break; }
          break;
        }
        const nextParsed = parseListLine(nextLine);
        if (nextParsed) break;
        if (/^\s{2,}/.test(nextLine) && !/^(\s*)(`{3,}|~{3,})/.test(nextLine)) {
          contentParts.push(nextLine.trim());
          idx++;
        } else {
          break;
        }
      }

      let itemBody = contentParts.join(' ');
      let checkbox = '';
      const taskMatch = /^\[( |x|X)\]\s+(.*)$/.exec(itemBody);
      if (taskMatch) {
        const checked = taskMatch[1].toLowerCase() === 'x';
        checkbox = '<input type="checkbox" disabled' + (checked ? ' checked' : '') + '> ';
        itemBody = taskMatch[2];
      }
      let itemHtml = checkbox + renderInline(itemBody, resolveLink);

      while (idx < sliceLines.length) {
        const nextParsed = parseListLine(sliceLines[idx]);
        if (nextParsed && nextParsed.indent > baseIndent) {
          const nested = parseList(sliceLines, idx, nextParsed.indent, nextParsed.ordered);
          itemHtml += nested.html;
          idx = nested.nextIndex;
        } else {
          break;
        }
      }

      items.push(itemHtml);
    }

    const tag = ordered ? 'ol' : 'ul';
    return {
      html: '<' + tag + '>' + items.map(entry => '<li>' + entry + '</li>').join('') + '</' + tag + '>',
      nextIndex: idx
    };
  }

  html.push(renderBlocksSlice(lines, true));
  return {
    html: html.join('\n'),
    title,
    description: description ?? '',
    headings
  };
}
