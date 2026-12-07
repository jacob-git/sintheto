export const resetBehavior = 'Sample data stays in memory for this preview session. Resetting preview data or reloading the starter restores the selected preset; blueprint exports never include records.';

export const entries = [
  {
    id: 'purchase-approvals',
    name: 'Purchase approvals',
    kind: 'workflow',
    version: '1.1.0',
    showcase: true,
    audience: 'Procurement leads and department budget owners',
    job: 'Route purchase requests by cost threshold, track review deadlines, and keep a traceable decision register.',
    detail: 'Route purchase requests by amount and track decisions in a live register.',
    file: '../apps/northline.json',
    fixtures: '../examples/northline-fixtures.json',
    connectors: [],
    setupFields: ['Department choices', 'Escalation threshold ($5,000)', 'Review deadline hours (48h)', 'Approved spend currency'],
    fixturePresets: ['sample', 'blank'],
    resetBehavior,
    upgradeNotes: [
      { version: '1.1.0', summary: 'Added 48-hour review deadlines on pending states without changing existing fields.', migration: 'No record migration required; older records without dueAt show No deadline recorded.' },
      { version: '1.0.0', summary: 'Initial split intake, priority review queue, compact decisions, and purchase register.', migration: 'Baseline starter schema.' }
    ]
  },
  {
    id: 'service-desk',
    name: 'Service desk',
    kind: 'workflow',
    version: '1.1.0',
    showcase: true,
    audience: 'Internal IT, workplace, and operations coordinators',
    job: 'Intake internal requests, assign coordinators, flag overdue tickets, and record resolution history.',
    detail: 'Collect internal requests, assign work, and track it to resolution.',
    file: '../examples/templates/service-desk.json',
    fixtures: '../examples/templates/service-desk-fixtures.json',
    connectors: [],
    setupFields: ['Service coordinators', 'Request categories', 'Priority levels', 'Deadline and escalation hours (48h / +12h)'],
    fixturePresets: ['sample', 'blank'],
    resetBehavior,
    upgradeNotes: [
      { version: '1.1.0', summary: 'Added coordinator assignment handoffs, work history, and 48-hour deadlines with 12-hour escalation flags.', migration: 'No record migration required; existing tickets retain their current status and show No deadline recorded if undated.' },
      { version: '1.0.0', summary: 'Initial service intake, triage queue, and request register.', migration: 'Baseline starter schema.' }
    ]
  },
  {
    id: 'customer-onboarding',
    name: 'Customer Onboarding',
    kind: 'workflow',
    version: '1.0.0',
    showcase: true,
    audience: 'Implementation managers and customer success leads',
    job: 'Coordinate customer rollouts from kickoff through launch review and recorded handoff.',
    detail: 'Track implementation, clear launch blockers, and hand off to Customer Success.',
    file: '../examples/templates/customer-onboarding.json',
    fixtures: '../examples/templates/customer-onboarding-fixtures.json',
    connectors: [],
    setupFields: ['Customer accounts', 'Implementation leads', 'Setup tracks', 'Launch checklist milestones'],
    fixturePresets: ['sample', 'blank'],
    resetBehavior,
    upgradeNotes: [
      { version: '1.0.0', summary: 'Initial rollout workflow with account and lead references, blocker tracking, and launch confirmation.', migration: 'Baseline starter schema.' }
    ]
  },
  {
    id: 'hospital-facilities',
    name: 'Hospital Facilities Desk',
    kind: 'workflow',
    version: '1.0.0',
    showcase: true,
    audience: 'Facilities coordinators and equipment operations teams',
    job: 'Track equipment availability alongside active fault repairs and return-to-service checks.',
    detail: 'Keep the equipment board in sync with fault reports, repairs, and releases.',
    file: '../apps/hospital-facilities.json',
    fixtures: '../examples/templates/hospital-facilities-fixtures.json',
    connectors: [],
    setupFields: ['Equipment inventory', 'Assigned units and storage locations', 'Facilities priority choices', 'Release review confirmation'],
    fixturePresets: ['sample', 'blank'],
    resetBehavior,
    upgradeNotes: [
      { version: '1.0.0', summary: 'Initial equipment readiness board linked exclusively to repair work orders and release review.', migration: 'Baseline starter schema.' }
    ]
  },
  {
    id: 'asset-register',
    name: 'Asset register',
    kind: 'data',
    version: '1.1.0',
    showcase: false,
    audience: 'Operations, warehouse, and field equipment managers',
    job: 'Catalog equipment by site and owner while tracking maintenance repairs and derived readiness.',
    detail: 'Locate equipment by site or owner, flag maintenance issues, and track repairs back to service.',
    file: '../examples/templates/asset-register.json',
    fixtures: '../examples/templates/asset-register-fixtures.json',
    connectors: [],
    setupFields: ['Operating locations', 'Asset owner teams', 'Asset tags and equipment records', 'Maintenance issue types'],
    fixturePresets: ['sample', 'blank'],
    resetBehavior,
    upgradeNotes: [
      { version: '1.1.0', summary: 'Replaced manual availability flag with an owners directory and exclusive maintenance workflow driving readiness.', migration: 'Replace free-text asset owner values with owner record IDs before migrating existing 1.0.0 datasets.' },
      { version: '1.0.0', summary: 'Initial searchable equipment register and operating locations.', migration: 'Baseline starter schema.' }
    ]
  },
  {
    id: 'church-ministry',
    name: 'Church Ministry Hub',
    kind: 'data',
    version: '1.1.0',
    showcase: false,
    audience: 'Ministry coordinators and volunteer team leads',
    job: 'Schedule services, copy recurring rosters without duplicate assignments, and publish a mobile volunteer view.',
    detail: 'Plan or copy services, fill open serving slots, and give volunteers a quick assignment view.',
    file: '../examples/templates/church-ministry.json',
    fixtures: '../examples/templates/church-ministry-fixtures.json',
    connectors: [],
    setupFields: ['Services and local times', 'Volunteer display names and teams', 'Serving roles and arrival stations'],
    fixturePresets: ['sample', 'blank'],
    resetBehavior,
    upgradeNotes: [
      { version: '1.1.0', summary: 'Added service slot copying from an earlier week with optional volunteer carry-over.', migration: 'No record migration required; compatible with all 1.0.0 schedules and slots.' },
      { version: '1.0.0', summary: 'Initial service roster, duplicate-slot protection, and read-only phone assignment view.', migration: 'Baseline starter schema.' }
    ]
  },
  {
    id: 'admin-operations',
    name: 'Admin Operations Desk',
    kind: 'workflow',
    version: '1.0.0',
    showcase: false,
    audience: 'Workspace administrators testing role-separated request reviews',
    job: 'Enforce requester and reviewer boundaries on operational requests and prevent self-approval.',
    detail: 'Submit a request, switch demo roles, and verify that even a reviewer cannot approve their own request.',
    file: '../examples/templates/admin-operations.json',
    fixtures: '../examples/templates/admin-operations-fixtures.json',
    connectors: [],
    setupFields: ['Read and write roles', 'Submitter and reviewer roles', 'Request categories'],
    fixturePresets: ['sample', 'blank'],
    resetBehavior,
    upgradeNotes: [
      { version: '1.0.0', summary: 'Initial role-protected workflow with fictional Studio actor switching.', migration: 'Baseline starter schema.' }
    ]
  },
  {
    id: 'resource-hub',
    name: 'Team resource hub',
    kind: 'content',
    version: '1.1.0',
    showcase: false,
    audience: 'New hires, team leads, and operations documentation owners',
    job: 'Publish searchable policies, guide first-week onboarding tasks, and organize team reference pages.',
    detail: 'Search team policies and guides, complete onboarding tasks, and organize handbook pages.',
    file: '../examples/templates/resource-hub.json',
    fixtures: '../examples/templates/resource-hub-fixtures.json',
    connectors: [],
    setupFields: ['Policies and guides index', 'Onboarding checklist tasks', 'First-week and working agreements copy'],
    fixturePresets: ['sample', 'blank'],
    resetBehavior,
    upgradeNotes: [
      { version: '1.1.0', summary: 'Added searchable policies/guides index, editable onboarding checklist, and Edit & organize guidance.', migration: 'No record migration required; 1.0.0 sites only had static narrative pages.' },
      { version: '1.0.0', summary: 'Initial three-page editorial handbook.', migration: 'Baseline starter schema.' }
    ]
  }
];

export const showcaseStarters = new Map([
  ['northline', 'purchase-approvals'],
  ['hospital-facilities', 'hospital-facilities'],
  ['service-desk', 'service-desk'],
  ['customer-onboarding', 'customer-onboarding']
]);

export const sampleRemixStarter = id => showcaseStarters.get(id);

export function starterInfo(id) {
  const entry = entries.find(item => item.id === id);
  if (!entry) return null;
  return { id: entry.id, name: entry.name, version: entry.version, showcase: entry.showcase, audience: entry.audience, job: entry.job };
}
