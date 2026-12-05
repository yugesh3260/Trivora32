/**
 * DEMO DATA — every record in this file is mocked.
 * No database, AI, upload, or search backend is connected yet.
 * Types are shaped so a future Supabase + Gemini integration can
 * replace these constants with real queries without touching the UI.
 */

export type ProcessingStatus = 'indexed' | 'processing' | 'queued' | 'failed';

export type DocumentCategory =
  | 'Meeting Transcript'
  | 'Project Report'
  | 'Technical Discussion'
  | 'Decision Record'
  | 'Policy'
  | 'Research Notes';

export interface DocumentRecord {
  id: string;
  title: string;
  category: DocumentCategory;
  project: string;
  owner: string;
  team: string[];
  uploadedAt: string; // ISO date
  sizeKb: number;
  status: ProcessingStatus;
  summary: string;
  knowledgeRecords: number;
}

export interface AiActivityItem {
  id: string;
  kind: 'query' | 'discovery' | 'indexing' | 'recommendation';
  title: string;
  detail: string;
  at: string; // ISO datetime
}

export interface ForgottenKnowledgeAlert {
  id: string;
  currentIssue: string;
  currentIssueProject: string;
  historicalSolution: string;
  historicalSource: string;
  historicalDate: string;
  similarity: number; // 0..100
  rationale: string;
  recommendation: string;
  status: 'new' | 'reviewed' | 'dismissed';
}

export type GraphNodeType =
  | 'project'
  | 'employee'
  | 'document'
  | 'decision'
  | 'problem'
  | 'solution'
  | 'event';

export interface GraphNode {
  id: string;
  label: string;
  type: GraphNodeType;
  detail: string;
  meta?: string;
}

export interface GraphLink {
  source: string;
  target: string;
  label?: string;
}

export interface TimelineEvent {
  id: string;
  date: string; // ISO date
  title: string;
  description: string;
  project: string;
  kind: 'decision' | 'milestone' | 'discussion' | 'incident';
  participants: string[];
}

export const demoStats = {
  totalDocuments: 248,
  knowledgeRecords: 1847,
  activeProjects: 9,
  decisionsStored: 132,
  forgottenDiscoveries: 17,
  documentsThisWeek: 12,
};

export const demoDocuments: DocumentRecord[] = [
  {
    id: 'doc-001',
    title: 'Atlas Platform — Q3 Architecture Review',
    category: 'Meeting Transcript',
    project: 'Atlas Platform',
    owner: 'Maya Lindqvist',
    team: ['Platform', 'Infrastructure'],
    uploadedAt: '2026-12-03',
    sizeKb: 412,
    status: 'indexed',
    summary:
      'Leadership reviewed the Atlas service-mesh migration, agreed on a phased rollout and deferred the multi-region decision to Q1.',
    knowledgeRecords: 14,
  },
  {
    id: 'doc-002',
    title: 'Helios Data Pipeline — Failure Postmortem',
    category: 'Project Report',
    project: 'Helios Pipeline',
    owner: 'Daniel Okafor',
    team: ['Data'],
    uploadedAt: '2026-12-02',
    sizeKb: 268,
    status: 'indexed',
    summary:
      'Root-cause analysis of the November ingestion outage, including the idempotency fix and monitoring gaps identified during the incident.',
    knowledgeRecords: 11,
  },
  {
    id: 'doc-003',
    title: 'Vector Search Benchmarking Session',
    category: 'Technical Discussion',
    project: 'Echo Core',
    owner: 'Priya Raman',
    team: ['AI Research'],
    uploadedAt: '2026-11-28',
    sizeKb: 194,
    status: 'processing',
    summary:
      'Benchmark notes comparing embedding models for internal semantic search, with latency and recall trade-offs per candidate.',
    knowledgeRecords: 8,
  },
  {
    id: 'doc-004',
    title: 'Decision Record: Vendor Lock-in Policy',
    category: 'Decision Record',
    project: 'Governance',
    owner: 'Sofia Marchetti',
    team: ['Legal', 'Platform'],
    uploadedAt: '2026-11-25',
    sizeKb: 88,
    status: 'indexed',
    summary:
      'Approved policy requiring exit-cost analysis for any infrastructure vendor contract above the procurement threshold.',
    knowledgeRecords: 5,
  },
  {
    id: 'doc-005',
    title: 'Nimbus Mobile — Beta Feedback Synthesis',
    category: 'Project Report',
    project: 'Nimbus Mobile',
    owner: 'Jonas Weber',
    team: ['Mobile', 'Product'],
    uploadedAt: '2026-11-21',
    sizeKb: 156,
    status: 'indexed',
    summary:
      'Synthesis of beta tester feedback highlighting offline-sync gaps and onboarding friction ahead of the January release.',
    knowledgeRecords: 9,
  },
  {
    id: 'doc-006',
    title: 'Security Compliance Onboarding Checklist',
    category: 'Policy',
    project: 'Governance',
    owner: 'Amara Diallo',
    team: ['Security'],
    uploadedAt: '2026-11-18',
    sizeKb: 42,
    status: 'indexed',
    summary:
      'Mandatory checklist for new services covering access reviews, secret rotation, and audit logging requirements.',
    knowledgeRecords: 6,
  },
  {
    id: 'doc-007',
    title: 'Atlas Migration — Risk Register Discussion',
    category: 'Technical Discussion',
    project: 'Atlas Platform',
    owner: 'Maya Lindqvist',
    team: ['Platform'],
    uploadedAt: '2026-11-14',
    sizeKb: 121,
    status: 'queued',
    summary:
      'Open discussion of migration risks, including traffic-shadowing strategy and rollback criteria for stateful services.',
    knowledgeRecords: 0,
  },
  {
    id: 'doc-008',
    title: 'Helios Schema Evolution Research Notes',
    category: 'Research Notes',
    project: 'Helios Pipeline',
    owner: 'Daniel Okafor',
    team: ['Data'],
    uploadedAt: '2026-11-09',
    sizeKb: 77,
    status: 'failed',
    summary:
      'Exploratory notes on backward-compatible schema strategies; processing failed and re-upload is required.',
    knowledgeRecords: 0,
  },
];

export const demoAiActivity: AiActivityItem[] = [
  {
    id: 'act-001',
    kind: 'discovery',
    title: 'Historical match found for Helios ingestion lag',
    detail:
      'A 92% similarity match to the March 2026 idempotency fix was surfaced from the Helios postmortem archive.',
    at: '2026-12-04T14:22:00Z',
  },
  {
    id: 'act-002',
    kind: 'query',
    title: 'Assistant query: "Why did we reject vendor X?"',
    detail:
      'Answered from 3 verified sources including the Vendor Lock-in Decision Record.',
    at: '2026-12-04T11:05:00Z',
  },
  {
    id: 'act-003',
    kind: 'indexing',
    title: '8 documents indexed overnight',
    detail: '248 total documents now searchable. 1 item failed processing and needs re-upload.',
    at: '2026-12-04T03:30:00Z',
  },
  {
    id: 'act-004',
    kind: 'recommendation',
    title: 'Recommended reading: Atlas risk register',
    detail:
      'Flagged for the Platform team before the Q1 multi-region decision reopens.',
    at: '2026-12-03T17:48:00Z',
  },
  {
    id: 'act-005',
    kind: 'query',
    title: 'Assistant query: "What did we decide about offline sync?"',
    detail:
      'Answered from the Nimbus beta synthesis and two related transcripts.',
    at: '2026-12-02T09:12:00Z',
  },
];

export const demoForgottenAlerts: ForgottenKnowledgeAlert[] = [
  {
    id: 'fk-001',
    currentIssue: 'Helios ingestion pipeline shows rising lag during nightly bulk loads.',
    currentIssueProject: 'Helios Pipeline',
    historicalSolution:
      'Batch idempotency keys eliminated duplicate writes and cut lag by 70% in March 2026.',
    historicalSource: 'Helios Data Pipeline — Failure Postmortem',
    historicalDate: '2026-03-17',
    similarity: 92,
    rationale:
      'The current lag pattern matches the pre-fix signature from the March incident: duplicate event writes under bulk load. The same metric moved the same way for two consecutive nights.',
    recommendation:
      'Review the March idempotency fix before escalating. The monitoring gap that delayed detection last time has not been closed.',
    status: 'new',
  },
  {
    id: 'fk-002',
    currentIssue: 'Nimbus Mobile beta users report silent sync failures on poor connections.',
    currentIssueProject: 'Nimbus Mobile',
    historicalSolution:
      'The 2025 Atlas sync rework solved an identical flaky-network failure by queueing writes with exponential backoff.',
    historicalSource: 'Atlas Platform — Q1 Sync Rework Transcript',
    historicalDate: '2025-09-08',
    similarity: 84,
    rationale:
      'Failure mode (silent data loss on intermittent connections) and affected component (write path) are near-identical to the Atlas case documented in the archived transcript.',
    recommendation:
      'Port the Atlas queue-and-backoff pattern into the Nimbus sync layer and add the connection-quality telemetry it introduced.',
    status: 'new',
  },
  {
    id: 'fk-003',
    currentIssue: 'New governance review asks why the exit-cost clause exists in vendor contracts.',
    currentIssueProject: 'Governance',
    historicalSolution:
      'The clause was added after a 2024 vendor deprecation left two services unsupported for six weeks.',
    historicalSource: 'Decision Record: Vendor Lock-in Policy',
    historicalDate: '2026-11-25',
    similarity: 76,
    rationale:
      'The question mirrors the original trigger for the policy. The decision record contains the incident summary and the cost analysis that justified the clause.',
    recommendation:
      'Attach the original decision record to the governance review thread instead of reconstructing the rationale.',
    status: 'reviewed',
  },
];

export const demoGraph: { nodes: GraphNode[]; links: GraphLink[] } = {
  nodes: [
    { id: 'n1', label: 'Echo Core', type: 'project', detail: 'Flagship organizational-memory platform. Active since Q2 2025.', meta: 'Project' },
    { id: 'n2', label: 'Atlas Platform', type: 'project', detail: 'Service-mesh migration program, phased rollout planned for Q1 2027.', meta: 'Project' },
    { id: 'n3', label: 'Helios Pipeline', type: 'project', detail: 'Data ingestion platform. Recovering from the November outage.', meta: 'Project' },
    { id: 'n4', label: 'Nimbus Mobile', type: 'project', detail: 'Mobile client entering general availability in January 2027.', meta: 'Project' },
    { id: 'n5', label: 'Maya Lindqvist', type: 'employee', detail: 'Principal engineer, Platform team. Owns the Atlas architecture reviews.', meta: 'Platform' },
    { id: 'n6', label: 'Daniel Okafor', type: 'employee', detail: 'Data engineering lead. Authored the Helios postmortem.', meta: 'Data' },
    { id: 'n7', label: 'Priya Raman', type: 'employee', detail: 'AI research engineer running embedding benchmarks for Echo Core.', meta: 'AI Research' },
    { id: 'n8', label: 'Atlas Q3 Architecture Review', type: 'document', detail: 'Transcript covering the phased rollout agreement.', meta: 'Meeting Transcript' },
    { id: 'n9', label: 'Helios Failure Postmortem', type: 'document', detail: 'Root-cause analysis of the November ingestion outage.', meta: 'Project Report' },
    { id: 'n10', label: 'Vector Search Benchmarks', type: 'document', detail: 'Embedding model comparison for internal semantic search.', meta: 'Technical Discussion' },
    { id: 'n11', label: 'Phased rollout over big-bang cutover', type: 'decision', detail: 'Atlas migrates service by service with traffic shadowing; big-bang rejected.', meta: 'Decided Q3 2026' },
    { id: 'n12', label: 'Defer multi-region to Q1', type: 'decision', detail: 'Multi-region Atlas deployment postponed pending cost analysis.', meta: 'Decided Q3 2026' },
    { id: 'n13', label: 'Duplicate writes under bulk load', type: 'problem', detail: 'Helios root cause: events reprocessed after partial failures.', meta: 'Open' },
    { id: 'n14', label: 'Flaky-network sync loss', type: 'problem', detail: 'Nimbus writes silently dropped on unstable connections.', meta: 'Open' },
    { id: 'n15', label: 'Idempotency keys on ingestion', type: 'solution', detail: 'March 2026 fix that cut Helios lag by 70%.', meta: 'Verified' },
    { id: 'n16', label: 'Queue-and-backoff sync pattern', type: 'solution', detail: 'Atlas 2025 pattern candidate for the Nimbus sync layer.', meta: 'Verified' },
  ],
  links: [
    { source: 'n1', target: 'n7' },
    { source: 'n1', target: 'n10' },
    { source: 'n2', target: 'n5' },
    { source: 'n2', target: 'n8' },
    { source: 'n2', target: 'n11' },
    { source: 'n2', target: 'n12' },
    { source: 'n3', target: 'n6' },
    { source: 'n3', target: 'n9' },
    { source: 'n3', target: 'n13' },
    { source: 'n13', target: 'n15', label: 'solved by' },
    { source: 'n4', target: 'n14' },
    { source: 'n14', target: 'n16', label: 'solved by' },
    { source: 'n9', target: 'n13' },
    { source: 'n8', target: 'n11' },
    { source: 'n10', target: 'n1' },
    { source: 'n5', target: 'n11' },
    { source: 'n6', target: 'n15' },
    { source: 'n16', target: 'n14' },
    { source: 'n4', target: 'n16' },
    { source: 'n1', target: 'n2' },
    { source: 'n1', target: 'n3' },
    { source: 'n1', target: 'n4' },
  ],
};

export const demoTimeline: TimelineEvent[] = [
  {
    id: 'tl-001',
    date: '2026-12-03',
    title: 'Atlas Q3 architecture review concluded',
    description:
      'Phased rollout confirmed; multi-region deployment deferred to Q1 pending cost analysis.',
    project: 'Atlas Platform',
    kind: 'decision',
    participants: ['Maya Lindqvist', 'Platform leads'],
  },
  {
    id: 'tl-002',
    date: '2026-11-30',
    title: 'Helios ingestion outage resolved',
    description:
      'Nightly bulk-load failure contained; duplicate-write fix deployed and postmortem scheduled.',
    project: 'Helios Pipeline',
    kind: 'incident',
    participants: ['Daniel Okafor', 'Data on-call'],
  },
  {
    id: 'tl-003',
    date: '2026-11-25',
    title: 'Vendor lock-in policy approved',
    description:
      'Exit-cost analysis now mandatory for infrastructure contracts above the procurement threshold.',
    project: 'Governance',
    kind: 'decision',
    participants: ['Sofia Marchetti', 'Legal'],
  },
  {
    id: 'tl-004',
    date: '2026-11-21',
    title: 'Nimbus beta feedback synthesis published',
    description:
      'Offline-sync gaps and onboarding friction named top blockers for the January release.',
    project: 'Nimbus Mobile',
    kind: 'milestone',
    participants: ['Jonas Weber', 'Mobile', 'Product'],
  },
  {
    id: 'tl-005',
    date: '2026-11-14',
    title: 'Atlas risk register working session',
    description:
      'Traffic-shadowing strategy and rollback criteria debated for stateful services.',
    project: 'Atlas Platform',
    kind: 'discussion',
    participants: ['Maya Lindqvist', 'Platform'],
  },
  {
    id: 'tl-006',
    date: '2026-11-02',
    title: 'Echo Core embedding benchmark kickoff',
    description:
      'AI Research began comparing candidate embedding models for internal semantic search.',
    project: 'Echo Core',
    kind: 'milestone',
    participants: ['Priya Raman', 'AI Research'],
  },
  {
    id: 'tl-007',
    date: '2026-10-19',
    title: 'Knowledge growth target agreed',
    description:
      'Leadership set the goal of 2,500 indexed knowledge records by the end of Q1 2027.',
    project: 'Echo Core',
    kind: 'decision',
    participants: ['Executive team'],
  },
];

/** Monthly knowledge-growth series (demo). */
export const demoGrowthSeries = [
  { month: 'Jul', documents: 148, records: 620 },
  { month: 'Aug', documents: 163, records: 748 },
  { month: 'Sep', documents: 181, records: 902 },
  { month: 'Oct', documents: 202, records: 1120 },
  { month: 'Nov', documents: 236, records: 1533 },
  { month: 'Dec', documents: 248, records: 1847 },
];

export const demoCategoryBreakdown = [
  { category: 'Meeting Transcripts', count: 86 },
  { category: 'Project Reports', count: 54 },
  { category: 'Technical Discussions', count: 47 },
  { category: 'Decision Records', count: 33 },
  { category: 'Policies', count: 15 },
  { category: 'Research Notes', count: 13 },
];

export const demoProjectActivity = [
  { project: 'Atlas Platform', contributions: 62 },
  { project: 'Helios Pipeline', contributions: 48 },
  { project: 'Echo Core', contributions: 41 },
  { project: 'Nimbus Mobile', contributions: 29 },
  { project: 'Governance', contributions: 18 },
];

export const demoRecommendedReading = [
  {
    id: 'rec-001',
    title: 'Helios Failure Postmortem',
    reason:
      'Directly relevant to the current ingestion-lag investigation. Contains the verified March fix.',
    audience: 'Data team',
  },
  {
    id: 'rec-002',
    title: 'Atlas Migration Risk Register Discussion',
    reason:
      'Reopens with the Q1 multi-region decision; rollback criteria remain unresolved.',
    audience: 'Platform team',
  },
  {
    id: 'rec-003',
    title: 'Vector Search Benchmarking Session',
    reason:
      'Feeds the semantic-search rollout planned for Echo Core next quarter.',
    audience: 'AI Research',
  },
];

/** Demo assistant conversations — responses are pre-written, not generated. */
export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  sources?: { title: string; ref: string; verified: boolean }[];
  followUps?: string[];
  isAiGeneratedNote?: string;
}

export const demoConversations: { id: string; title: string; at: string }[] = [
  { id: 'conv-1', title: 'Why did we reject vendor X?', at: '2026-12-04' },
  { id: 'conv-2', title: 'Offline sync decisions', at: '2026-12-02' },
  { id: 'conv-3', title: 'Atlas rollout history', at: '2026-11-27' },
];

export const demoSuggestedQuestions = [
  'Why did we choose a phased rollout for Atlas?',
  'What solved the last ingestion lag incident?',
  'Which decisions are still open going into Q1?',
  'How did we handle flaky-network sync in the past?',
];

export const cannedAnswer = (question: string): ChatMessage => {
  const q = question.toLowerCase();
  if (q.includes('phased') || q.includes('rollout') || q.includes('atlas')) {
    return {
      id: `ans-${Date.now()}`,
      role: 'assistant',
      text: 'Based on the Q3 Architecture Review, Atlas chose a phased service-by-service rollout with traffic shadowing. A big-bang cutover was explicitly rejected because stateful services could not be rolled back safely. The multi-region deployment was deferred to Q1 pending cost analysis.',
      sources: [
        { title: 'Atlas Platform — Q3 Architecture Review', ref: 'doc-001', verified: true },
        { title: 'Atlas Migration — Risk Register Discussion', ref: 'doc-007', verified: true },
      ],
      followUps: [
        'What rollback criteria were discussed?',
        'Why was multi-region deferred?',
        'Who owns the migration risk register?',
      ],
      isAiGeneratedNote:
        'The summary above is an AI-generated synthesis of the cited sources. Verify against the originals before acting on it.',
    };
  }
  if (q.includes('ingestion') || q.includes('lag') || q.includes('helios')) {
    return {
      id: `ans-${Date.now()}`,
      role: 'assistant',
      text: 'The last ingestion-lag incident (March 2026) was solved by adding idempotency keys to batch writes, which eliminated duplicate processing and cut lag by roughly 70%. The November postmortem warns the same signature reappeared; Forgotten Knowledge Discovery has flagged this at 92% similarity.',
      sources: [
        { title: 'Helios Data Pipeline — Failure Postmortem', ref: 'doc-002', verified: true },
      ],
      followUps: [
        'When did the duplicate writes start?',
        'What monitoring gap was identified?',
        'Who applied the March fix?',
      ],
      isAiGeneratedNote:
        'The summary above is an AI-generated synthesis of the cited sources. Verify against the originals before acting on it.',
    };
  }
  if (q.includes('open') || q.includes('q1') || q.includes('decisions')) {
    return {
      id: `ans-${Date.now()}`,
      role: 'assistant',
      text: 'Open decisions heading into Q1: (1) the Atlas multi-region deployment, deferred pending cost analysis; (2) unresolved rollback criteria for stateful services in the migration risk register; (3) the Nimbus offline-sync rework, whose approach has not been ratified.',
      sources: [
        { title: 'Atlas Platform — Q3 Architecture Review', ref: 'doc-001', verified: true },
        { title: 'Nimbus Mobile — Beta Feedback Synthesis', ref: 'doc-005', verified: true },
      ],
      followUps: [
        'What does the risk register say about rollback?',
        'What is the Nimbus sync proposal?',
      ],
      isAiGeneratedNote:
        'The list above is an AI-generated synthesis of the cited sources. Verify against the originals before acting on it.',
    };
  }
  if (q.includes('sync') || q.includes('flaky') || q.includes('network')) {
    return {
      id: `ans-${Date.now()}`,
      role: 'assistant',
      text: 'The 2025 Atlas sync rework addressed identical flaky-network failures by queueing writes with exponential backoff, which stopped silent data loss. That verified pattern is the top candidate for the Nimbus Mobile sync layer.',
      sources: [
        { title: 'Atlas Platform — Q1 Sync Rework Transcript', ref: 'archived', verified: true },
        { title: 'Nimbus Mobile — Beta Feedback Synthesis', ref: 'doc-005', verified: true },
      ],
      followUps: [
        'What telemetry did the Atlas rework add?',
        'Has the pattern been ported to Nimbus yet?',
      ],
      isAiGeneratedNote:
        'The summary above is an AI-generated synthesis of the cited sources. Verify against the originals before acting on it.',
    };
  }
  return {
    id: `ans-${Date.now()}`,
    role: 'assistant',
    text: 'I cannot reliably answer that from the current demo archive. In the production build this will query your indexed documents and return cited answers. For now, try one of the suggested questions.',
    followUps: demoSuggestedQuestions.slice(0, 2),
  };
};

export const nodeTypeColor: Record<GraphNodeType, string> = {
  project: '#22d3ee',
  employee: '#a78bfa',
  document: '#60a5fa',
  decision: '#fbbf24',
  problem: '#f87171',
  solution: '#4ade80',
  event: '#f472b6',
};
