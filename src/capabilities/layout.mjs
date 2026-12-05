import { esc } from '../render.mjs';
import { fail, list, shape, text } from '../validation.mjs';

export const layoutCapability = {
  validate(block, at) {
    shape(block, ['type', 'mode', 'heading', 'blocks'], at);
    if (!['stack', 'regions', 'section'].includes(block.mode)) fail(at + ': unknown layout mode');
    if (block.heading !== undefined) text(block.heading, at + '.heading');
    list(block.blocks, at + '.blocks');
  },
  children(block) { return block.blocks; },
  render(block, { renderBlocks }) {
    const heading = block.heading === undefined ? '' : '<h2>' + esc(block.heading) + '</h2>';
    return '<section class="layout-' + block.mode + '">' + heading +
      '<div class="layout-content">' + renderBlocks(block.blocks) + '</div></section>';
  }
};
