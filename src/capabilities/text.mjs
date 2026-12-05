import { esc } from '../render.mjs';
import { shape, text } from '../validation.mjs';

export const textCapability = {
  validate(block, at) {
    shape(block, ['type', 'heading', 'body'], at);
    text(block.heading, at + '.heading');
    text(block.body, at + '.body', 4000);
  },
  render(block, { locale: { t } }) {
    return '<section class="text-block"><h2>' + esc(t(block.heading)) + '</h2><p>' + esc(t(block.body)) + '</p></section>';
  }
};
