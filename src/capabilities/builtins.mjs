import { createCapabilityRegistry } from '../registry.mjs';
import { browseDetailCapability, contentPageCapability, formPatternCapability } from './screen-patterns.mjs';
import { textCapability } from './text.mjs';
import { workflowCapability } from './workflow.mjs';

import { entityDetailCapability } from './entity-detail.mjs';
import { entityListCapability } from './entity-list.mjs';
import { entityFormCapability } from './entity-form.mjs';
import { layoutCapability } from './layout.mjs';
import { recordCapability, recordsCapability } from './records.mjs';

export function createBuiltinRegistry() {
  return createCapabilityRegistry()
    .register('text', textCapability)
    .register('content-page', contentPageCapability)
    .register('form', formPatternCapability)
    .register('browse-detail', browseDetailCapability)
    .register('workflow', workflowCapability)
    .register('entity-form', entityFormCapability)
    .register('entity-list', entityListCapability)
    .register('entity-detail', entityDetailCapability)
    .register('layout', layoutCapability)
    .register('records', recordsCapability)
    .register('record', recordCapability);
}
