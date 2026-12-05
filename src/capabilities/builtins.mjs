import { createCapabilityRegistry } from '../registry.mjs';
import { textCapability } from './text.mjs';
import { workflowCapability } from './workflow.mjs';

export function createBuiltinRegistry() {
  return createCapabilityRegistry()
    .register('text', textCapability)
    .register('workflow', workflowCapability);
}
