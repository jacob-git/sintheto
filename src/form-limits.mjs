// maxlength and server field validation count UTF-16 code units. Under
// application/x-www-form-urlencoded each can occupy up to nine wire bytes:
// up to three UTF-8 bytes, each escaped as %XX. A surrogate pair costs 12
// bytes for two units, so it fits the same envelope.
export const entityTextLimit = 500;
export const workflowTitleLimit = 200;
export const workflowTextLimit = 100;
export const decisionReasonLimit = 300;
export const numberInputLimit = 512;
export const referenceInputLimit = 512;
const minimum = 4 * 1024;
const overhead = 256; // Built-in revision, focus, decision and submit fields.
const fieldBytes = (name, valueBytes) => name.length + 2 + valueBytes;
const encodedText = units => units * 9;
const entityWireBytes = Object.freeze({
  text: encodedText(entityTextLimit),
  reference: encodedText(referenceInputLimit),
  number: numberInputLimit + 4, // A mantissa sign and an exponent sign may both be %2B.
  boolean: 5,
  date: 10,
  time: 5
});

export function actionFormLimit(block, segments, entities) {
  if (block.type === 'entity-list' && block.editable && segments[0] === 'import') return 512 * 1024;
  let bytes = overhead;
  if (block.type === 'entity-form' || block.type === 'form' || block.type === 'pallattu-form' || block.type === 'entity-list' && block.editable) {
    for (const field of entities.get(block.entity)?.fields ?? []) {
      bytes += fieldBytes(field.id, entityWireBytes[field.type]);
    }
    if (block.copyChildren) bytes += fieldBytes('_sintheto_copy_from', entityWireBytes.reference) + fieldBytes('_sintheto_copy_keep', 3);
  } else if (block.type === 'workflow') {
    if (segments.length) {
      bytes += block.assignment && segments.length === 1 ?
        Math.max(fieldBytes('_sintheto_assignee', entityWireBytes.reference), fieldBytes('decisionReason', encodedText(decisionReasonLimit))) :
        fieldBytes('decisionReason', encodedText(decisionReasonLimit));
    } else {
      bytes += fieldBytes('text', encodedText(workflowTitleLimit));
      for (const field of block.textFields ?? []) bytes += fieldBytes(field.id, encodedText(workflowTextLimit));
      for (const field of block.referenceFields ?? []) bytes += fieldBytes(field.id, entityWireBytes.reference);
      for (const field of block.numberFields ?? []) bytes += fieldBytes(field.id, entityWireBytes.number);
    }
  }
  // Validated v1 definitions already bound the number of fields. Keep an
  // independent ceiling as well, even for a host-provided definition.
  return Math.min(512 * 1024, Math.max(minimum, bytes));
}
