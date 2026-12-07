import { contentIndexCapability } from './content-index.mjs';
import { entityCopyCapability } from './entity-copy.mjs';
import { createCapabilityRegistry } from '../registry.mjs';
import { browseDetailCapability, contentPageCapability, formPatternCapability } from './screen-patterns.mjs';
import { textCapability } from './text.mjs';
import { operationsOverview } from './operations-overview.mjs';
import { workflowCapability, workflowIntakeCapability } from './workflow.mjs';

import { entityDetailCapability } from './entity-detail.mjs';
import { entityListCapability } from './entity-list.mjs';
import { entityFormCapability } from './entity-form.mjs';
import { layoutCapability } from './layout.mjs';
import { recordCapability, recordsCapability } from './records.mjs';

export function createBuiltinRegistry() {
  const builtin = capability => ({ ...capability, catalog: { builtin: true } });
  return createCapabilityRegistry()
    .register('text', builtin(textCapability))
    .register('content-page', builtin(contentPageCapability))
    .register('content-index', builtin(contentIndexCapability))
    .register('form', builtin(formPatternCapability))
    .register('browse-detail', builtin(browseDetailCapability))
    .register('operations-overview', builtin(operationsOverview))
    .register('workflow', builtin(workflowCapability))
    .register('workflow-intake', builtin(workflowIntakeCapability))
    .register('entity-form', builtin(entityFormCapability))
    .register('entity-copy', builtin(entityCopyCapability))
    .register('entity-list', builtin(entityListCapability))
    .register('entity-detail', builtin(entityDetailCapability))
    .register('layout', builtin(layoutCapability))
    .register('records', builtin(recordsCapability))
    .register('record', builtin(recordCapability));
}
