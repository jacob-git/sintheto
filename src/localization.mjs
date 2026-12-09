import { fail, text } from './validation.mjs';

const localeTag = /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}$/i;
const map = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export const runtimeMessages = Object.freeze({
  'chrome.skipToContent': 'Skip to content',
  'chrome.allApps': 'All apps',
  'chrome.applicationNav': 'Application',
  'chrome.draftPreview': 'Draft preview:',
  'chrome.draftPreviewNote': 'sample data only.',

  'overview.viewRecords': 'View records',
  'overview.openPage': 'Open {page}',
  'overview.filterPage': 'Filter in {page}',
  'overview.statusMix': 'Status breakdown',
  'overview.totalCount': '{count} total',
  'overview.needsAttention': 'Needs attention',
  'overview.viewAll': 'View all',
  'overview.byField': 'Breakdown by {field}',

  'workflow.submit': 'Submit',
  'workflow.submitAndView': 'Submit and view request',
  'workflow.searchRequests': 'Search requests',
  'workflow.status': 'Status',
  'workflow.priorityStatuses': 'Priority statuses',
  'workflow.allStatuses': 'All statuses',
  'workflow.deadline': 'Deadline',
  'workflow.allDeadlines': 'All deadlines',
  'workflow.overdue': 'Overdue',
  'workflow.needsEscalation': 'Needs escalation',
  'workflow.applyFilters': 'Apply filters',
  'workflow.clearFilters': 'Clear filters',
  'workflow.filterRequests': 'Filter requests',
  'workflow.matchingRequest': '{count} matching request',
  'workflow.matchingRequests': '{count} matching requests',
  'workflow.jumpToFirstResult': 'Jump to first result',
  'workflow.noMatchingFilters': 'No requests match these filters.',
  'workflow.noPriorityRequests': 'No requests in the priority queue.',
  'workflow.noRecords': 'No records yet.',
  'workflow.pages': 'Pages',
  'workflow.pageOf': 'Page {active} of {last}',
  'workflow.previous': 'Previous',
  'workflow.next': 'Next',
  'workflow.confirmApproval': 'Confirm approval decision',
  'workflow.currentStatus': 'Current status',
  'workflow.reviewCurrentRecord': 'Review the current record',
  'workflow.openCurrentQueue': 'Open the current queue',
  'workflow.selectRecord': 'Select a record',
  'workflow.selectOption': 'Select an option',
  'workflow.assignRequest': 'Assign request',
  'workflow.reassignRequest': 'Reassign request',
  'workflow.selectAssignee': 'Select an assignee',
  'workflow.saveAssignment': 'Save assignment',
  'workflow.noOtherAssignees': 'No other assignees are registered.',
  'workflow.reviewOnly': 'Review-only view. This account cannot submit requests.',
  'workflow.cannotSubmit': 'This account cannot submit requests.',
  'workflow.run': 'Run',
  'workflow.awaitingConfirmation': 'Awaiting human confirmation',
  'workflow.timerDue': 'Timer due',
  'workflow.timerBlocked': 'Timer blocked',
  'workflow.receiptWritten': 'Receipt written',
  'workflow.receiptPending': 'Receipt pending',
  'workflow.receiptFailed': 'Receipt failed after {attempts} attempts',
  'workflow.receiptRetryPending': 'Receipt retry pending (attempts: {attempts})',
  'workflow.due': 'Due',
  'workflow.noDeadlineRecorded': 'No deadline recorded',
  'workflow.dueIn': 'Due in {duration}',
  'workflow.overdueBy': '{duration} overdue',

  'workflow.history.submitted': 'Submitted',
  'workflow.history.timer': 'Timer advanced',
  'workflow.history.decision': 'Status changed',
  'workflow.history.assignment': 'Assignee changed',
  'workflow.history.noHistory': 'No history recorded',
  'workflow.history.workHistory': 'Work history',
  'workflow.history.decisionHistory': 'Decision history',
  'workflow.history.noRecordHistory': 'No history has been recorded for this request.',
  'workflow.history.earlierHidden': 'Earlier entries are not shown.',

  'workflow.register.newestFirst': '{heading} · newest first',
  'workflow.register.request': 'Request',
  'workflow.register.status': 'Status',
  'workflow.register.latestActivity': 'Latest activity',

  'workflow.record.status': 'Status',
  'workflow.record.lastDecision': 'Last decision:',

  'entity.createRecord': 'Create record',
  'entity.saveRecord': 'Save record',
  'entity.noRecords': 'No records yet.',
  'entity.noMatchingRecords': 'No records match.',
  'entity.search': 'Search',
  'entity.filterBy': 'Filter by {field}',
  'entity.all': 'All',
  'entity.unassigned': 'Unassigned',
  'entity.unavailableRecord': 'Unavailable record',
  'entity.yes': 'Yes',
  'entity.no': 'No',
  'entity.selectRecord': 'Select a record',
  'entity.selectValue': 'Select a value',
  'entity.useDefault': 'Use default',
  'entity.sortBy': 'Sort by',
  'entity.asEntered': 'As entered',
  'entity.order': 'Order',
  'entity.ascending': 'Ascending',
  'entity.descending': 'Descending',
  'entity.apply': 'Apply',
  'entity.applyFilters': 'Apply filters',
  'entity.filters': 'Filters',
  'entity.filtersAndSort': 'Filters & sort',
  'entity.filtersActive': '{label} · {count} active',
  'entity.clearFilters': 'Clear filters',
  'entity.clearFiltersAndSort': 'Clear filters and sort',
  'entity.matchingRecord': '{count} matching record',
  'entity.matchingRecords': '{count} matching records',
  'entity.details': 'Details',
  'entity.view': 'View',
  'entity.selected': 'Selected',
  'entity.viewRecord': 'View record {label}',
  'entity.recordDetails': 'Record details',
  'entity.closeDetails': 'Close details',
  'entity.clearSelection': 'Clear selection',
  'entity.backToResults': 'Back to results',
  'entity.selectForDetails': 'Select a record to see its details.',
  'entity.notFound': 'That record was not found.',
  'entity.notSet': 'Not set',
  'entity.current': 'Current',
  'entity.notSaved': 'Not saved',
  'entity.conflictNotice': 'Your changes were not saved. The editor below shows the current values.',
  'entity.previousPage': 'Previous page',
  'entity.nextPage': 'Next page',
  'entity.pageOf': 'Page {current} of {pages}',
  'entity.pagination': '{heading} pagination',
  'entity.copyNone': 'Start with no copied records',
  'entity.viewState': 'Record state',
  'entity.activeOnly': 'Active',
  'entity.archivedOnly': 'Archived',
  'entity.allRecords': 'All',
  'entity.archiveRecord': 'Archive record',
  'entity.restoreRecord': 'Restore record',
  'entity.archivedBadge': 'Archived',
  'entity.importExport': 'Import & export CSV',
  'entity.exportCsv': 'Download CSV',
  'entity.exportAllCsv': 'Download CSV (including archived)',
  'entity.importCsvLabel': 'CSV data (first row must use declared field IDs)',
  'entity.previewImport': 'Preview import',
  'entity.confirmImport': 'Import {count} valid record(s)',

  'validation.titleLength': 'Enter 1 to 200 characters.',
  'validation.workflowLimit': 'This local demo supports 1,000 records per workflow.',
  'validation.entityLimit': 'This local demo supports 1,000 records per entity.',
  'validation.fieldRequired': '{field} is required.',
  'validation.fieldAllowedValue': '{field} must use an allowed value.',
  'validation.fieldFiniteNumber': '{field} must be a finite number.',
  'validation.fieldNumber': '{field} must be a number.',
  'validation.currencyScale': '{field} must use at most {scale} decimal places for {currency}.',
  'validation.fieldBoolean': '{field} must be true or false.',
  'validation.fieldInvalid': 'Invalid value for {field}.',
  'validation.fieldExistingRecord': '{field} must point to an existing record.',
  'validation.exclusiveActive': 'This record already has an active work item. Use the existing item.',
  'validation.workflowRevisionConflict': 'This decision was not saved. Review the current record before trying again.',
  'validation.transitionUnavailable': 'This transition is no longer available. Review the current status.',
  'validation.timerScheduled': 'This transition is scheduled by the timer.',
  'validation.confirmApproval': 'Confirm the approval decision first.',
  'validation.decisionReasonLength': 'Enter a decision reason of 1 to 300 characters.',
  'validation.assignmentUnavailable': 'Assignment is not available in this status.',
  'validation.existingAssignee': 'Choose an existing assignee.',
  'validation.assignFromQueue': 'Assign the request from the queue after submitting it.',
  'validation.cannotSubmit': 'This account cannot submit requests.',
  'validation.cannotReview': 'This account cannot review requests.',
  'validation.ownRequest': 'A reviewer must be authorized and cannot review their own request.',
  'validation.notFound': 'Record not found.',
  'validation.entityRevisionConflict': 'This editor is out of date. Review the latest record before saving again.',
  'validation.uniqueConflict': 'A record already uses this combination: {fields}.',
  'validation.alreadyArchived': 'This record is already archived.',
  'validation.notArchived': 'This record is not archived.',
  'validation.editArchived': 'Restore this archived record before editing it.',
  'validation.copySourceRequired': 'Choose an existing record to copy from.',
  'validation.copyReferenceMissing': '{field} must reference an existing record.',
  'validation.ruleBypassApproval': 'A workflow rule cannot bypass a human approval state.',
  'validation.ruleNamedDecision': 'A workflow rule cannot perform a named decision.',
  'validation.ruleDisallowedTransition': 'A workflow rule requested a disallowed state transition.'
});

export function validateTranslations(catalogs) {
  if (!map(catalogs) || Object.keys(catalogs).length > 12) fail('app.translations must map up to 12 locales to dictionaries');
  const seen = new Set();
  for (const [locale, strings] of Object.entries(catalogs)) {
    const lower = locale.toLowerCase();
    if (!localeTag.test(locale) || lower === 'en' || seen.has(lower) ||
      !Intl.NumberFormat.supportedLocalesOf([locale]).length) fail('app.translations: invalid or duplicate locale ' + locale);
    seen.add(lower);
    if (!map(strings) || Object.keys(strings).length > 500) fail('app.translations.' + locale + ' must contain up to 500 translations');
    for (const [key, value] of Object.entries(strings)) {
      text(key, 'translation key', 4000);
      text(value, 'translation value', 4000);
    }
  }
}

export function localize(app, header = '') {
  const available = new Map(Object.keys(app.translations ?? {}).map(locale => [locale.toLowerCase(), locale]));
  available.set('en', 'en');
  const preferences = String(header).slice(0, 2048).split(',').slice(0, 24).map(choice => {
    const [tag, q] = choice.trim().split(';').map(part => part.trim());
    const quality = q === undefined ? 1 : /^q=(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/i.test(q) ? Number(q.slice(2)) : 0;
    return { tag: tag.toLowerCase(), quality };
  }).filter(({ tag, quality }) => quality > 0 && localeTag.test(tag)).sort((a, b) => b.quality - a.quality);
  let lang = 'en';
  for (const { tag } of preferences) {
    const match = available.get(tag) ?? available.get(tag.split('-')[0]);
    if (match) { lang = match; break; }
  }
  const dictionary = app.translations?.[lang];
  const timeZone = app.timeZone ?? 'UTC';
  const number = new Intl.NumberFormat(lang, { maximumSignificantDigits: 17 });
  const dates = timeZone === 'UTC'
    ? new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })
    : new Intl.DateTimeFormat(lang, {
      year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
      timeZone, timeZoneName: 'short'
    });
  const calendar = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeZone: 'UTC' });
  const list = typeof Intl.ListFormat === 'function'
    ? new Intl.ListFormat(lang, { style: 'long', type: 'conjunction' })
    : { format: items => items.join(', ') };
  const t = value => dictionary && Object.hasOwn(dictionary, value) ? dictionary[value] : value;
  const interpolate = (template, params) => !params ? template :
    template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key) => Object.hasOwn(params, key) ? String(params[key]) : '{' + key + '}');
  const msg = (id, params) => {
    const fallback = Object.hasOwn(runtimeMessages, id) ? runtimeMessages[id] : id;
    const template = dictionary && Object.hasOwn(dictionary, id)
      ? dictionary[id]
      : dictionary && Object.hasOwn(dictionary, fallback)
        ? dictionary[fallback]
        : fallback;
    return interpolate(template, params);
  };
  const error = issue => {
    if (!issue) return '';
    if (typeof issue === 'string') return t(issue);
    if (dictionary && issue.message && Object.hasOwn(dictionary, issue.message)) return dictionary[issue.message];
    if (issue.messageId) {
      const params = issue.messageParams ? { ...issue.messageParams } : undefined;
      if (params?.field) params.field = t(params.field);
      if (Array.isArray(params?.fields)) params.fields = list.format(params.fields.map(t));
      return msg(issue.messageId, params);
    }
    return t(issue.message);
  };
  return {
    lang,
    t,
    msg,
    error,
    number: value => number.format(value),
    dateOnly: value => {
      const parsed = Date.parse(String(value) + 'T00:00:00Z');
      return Number.isFinite(parsed) ? calendar.format(parsed) : String(value);
    },
    dateLabel: value => dates.format(value) + (timeZone === 'UTC' ? ' UTC' : ''),
    date: value => lang === 'en' && timeZone === 'UTC'
      ? new Date(value).toISOString()
      : dates.format(value) + (timeZone === 'UTC' ? ' UTC' : '')
  };
}
