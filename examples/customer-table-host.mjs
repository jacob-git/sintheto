import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createAppServer } from '../src/server.mjs';

export function customerTable({ caption, headers, rows }, { escape, renderRecordLink }) {
  return '<table class="customer-table"><caption>' + escape(caption) + '</caption>' +
    '<thead><tr>' + headers.map(label => '<th scope="col">' + escape(label) + '</th>').join('') +
    '<th scope="col">Open</th></tr></thead><tbody>' + rows.map(row =>
      '<tr' + (row.selected ? ' data-selected' : '') + '>' +
      row.cells.map(cell => '<td>' + escape(cell) + '</td>').join('') +
      '<td>' + renderRecordLink(row) + '</td></tr>'
    ).join('') + '</tbody></table>';
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const server = createAppServer({
    directory: resolve(process.argv[2] ?? './apps'),
    dataDirectory: resolve(process.argv[3] ?? './.sintheto-customer-demo'),
    theme: { base: 'midnight', tokens: { accent: '#95e7da', focus: '#c4fff6' } },
    renderers: { entityTableV1: customerTable }
  });
  server.listen(3000, '127.0.0.1', () => console.log('Customer table: http://127.0.0.1:3000/directory'));
}
