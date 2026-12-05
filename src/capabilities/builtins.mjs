import { createCapabilityRegistry } from '../registry.mjs';
import { textCapability } from './text.mjs';
import { workflowCapability } from './workflow.mjs';

import { layoutCapability } from './layout.mjs';
import { recordCapability, recordsCapability } from './records.mjs';

export function createBuiltinRegistry() {
  return createCapabilityRegistry()
    .register('text', textCapability)
    .register('workflow', workflowCapability)
    .register('layout', layoutCapability)
    .register('records', recordsCapability)
    .register('record', recordCapability);
}
