import type {
  AppRole,
  AuthContextUser,
  SubmissionStatus,
  SubmissionType,
} from '@/lib/auth/rbac';
import {
  cannedAnswer,
  demoCategoryBreakdown,
  demoConversations,
  demoDocuments,
  demoForgottenAlerts,
  demoGraph,
  demoGrowthSeries,
  demoProjectActivity,
  demoTimeline,
} from '@/lib/demo-data';

const DEMO_ORG_ID = '00000000-0000-4000-8000-000000000001';
const DEMO_ORG_NAME = 'TRIVORA Demo Workspace';

export const DEMO_USERS: Record<AppRole, AuthContextUser> = {
  ADMIN: {
    id: '00000000-0000-4000-8000-000000000101',
    email: 'demo.admin@trivora-demo.local',
    fullName: 'Alex Mercer [DEMO]',
    department: 'Organization Administration',
    isActive: true,
    organizationId: DEMO_ORG_ID,
    organizationName: DEMO_ORG_NAME,
    isDemo: true,
    role: 'ADMIN',
    projectIds: [
      '00000000-0000-4000-8000-000000001001',
      '00000000-0000-4000-8000-000000001002',
      '00000000-0000-4000-8000-000000001003',
      '00000000-0000-4000-8000-000000001004',
    ],
  },
  MANAGER: {
    id: '00000000-0000-4000-8000-000000000102',
    email: 'demo.manager@trivora-demo.local',
    fullName: 'Maya Lin [DEMO]',
    department: 'Platform Engineering',
    isActive: true,
    organizationId: DEMO_ORG_ID,
    organizationName: DEMO_ORG_NAME,
    isDemo: true,
    role: 'MANAGER',
    projectIds: [
      '00000000-0000-4000-8000-000000001001',
      '00000000-0000-4000-8000-000000001002',
    ],
  },
  EMPLOYEE: {
    id: '00000000-0000-4000-8000-000000000103',
    email: 'demo.employee@trivora-demo.local',
    fullName: 'Jordan Lee [DEMO]',
    department: 'Data Engineering',
    isActive: true,
    organizationId: DEMO_ORG_ID,
    organizationName: DEMO_ORG_NAME,
    isDemo: true,
    role: 'EMPLOYEE',
    projectIds: [
      '00000000-0000-4000-8000-000000001001',
      '00000000-0000-4000-8000-000000001003',
    ],
  },
};

const DEMO_PROJECTS = [
  {
    id: '00000000-0000-4000-8000-000000001001',
    name: 'Atlas Platform [DEMO]',
    slug: 'atlas-platform-demo',
    description: '[DEMO] Service-mesh migration program with phased rollout.',
    status: 'active' as const,
    created_at: '2026-10-01T09:00:00Z',
    project_members: [
      {
        id: 'pm-1',
        user_id: DEMO_USERS.MANAGER.id,
        team_role: 'lead' as const,
        profiles: {
          id: DEMO_USERS.MANAGER.id,
          email: DEMO_USERS.MANAGER.email,
          full_name: DEMO_USERS.MANAGER.fullName,
          department: DEMO_USERS.MANAGER.department,
          is_active: true,
        },
      },
      {
        id: 'pm-2',
        user_id: DEMO_USERS.EMPLOYEE.id,
        team_role: 'member' as const,
        profiles: {
          id: DEMO_USERS.EMPLOYEE.id,
          email: DEMO_USERS.EMPLOYEE.email,
          full_name: DEMO_USERS.EMPLOYEE.fullName,
          department: DEMO_USERS.EMPLOYEE.department,
          is_active: true,
        },
      },
    ],
  },
  {
    id: '00000000-0000-4000-8000-000000001002',
    name: 'Helios Pipeline [DEMO]',
    slug: 'helios-pipeline-demo',
    description: '[DEMO] Nightly bulk ingestion pipeline and reliability monitoring.',
    status: 'active' as const,
    created_at: '2026-10-12T09:00:00Z',
    project_members: [
      {
        id: 'pm-3',
        user_id: DEMO_USERS.MANAGER.id,
        team_role: 'lead' as const,
        profiles: {
          id: DEMO_USERS.MANAGER.id,
          email: DEMO_USERS.MANAGER.email,
          full_name: DEMO_USERS.MANAGER.fullName,
          department: DEMO_USERS.MANAGER.department,
          is_active: true,
        },
      },
    ],
  },
  {
    id: '00000000-0000-4000-8000-000000001003',
    name: 'Nimbus Mobile [DEMO]',
    slug: 'nimbus-mobile-demo',
    description: '[DEMO] Offline-capable mobile client entering general availability.',
    status: 'active' as const,
    created_at: '2026-10-20T09:00:00Z',
    project_members: [
      {
        id: 'pm-4',
        user_id: DEMO_USERS.EMPLOYEE.id,
        team_role: 'member' as const,
        profiles: {
          id: DEMO_USERS.EMPLOYEE.id,
          email: DEMO_USERS.EMPLOYEE.email,
          full_name: DEMO_USERS.EMPLOYEE.fullName,
          department: DEMO_USERS.EMPLOYEE.department,
          is_active: true,
        },
      },
    ],
  },
  {
    id: '00000000-0000-4000-8000-000000001004',
    name: 'Echo Core R&D [DEMO]',
    slug: 'echo-core-rd-demo',
    description: '[DEMO] Restricted R&D workspace (Admin scope only).',
    status: 'active' as const,
    created_at: '2026-11-01T09:00:00Z',
    project_members: [],
  },
];

const PROJECT_NAME_TO_ID: Record<string, string> = {
  'Atlas Platform': DEMO_PROJECTS[0].id,
  'Helios Pipeline': DEMO_PROJECTS[1].id,
  'Nimbus Mobile': DEMO_PROJECTS[2].id,
  'Echo Core': DEMO_PROJECTS[3].id,
  Governance: DEMO_PROJECTS[0].id,
};

interface DemoSubmission {
  id: string;
  project_id: string;
  author_id: string;
  type: SubmissionType;
  title: string;
  content: string;
  file_name: string | null;
  status: SubmissionStatus;
  version: number;
  review_notes: string | null;
  created_at: string;
  updated_at: string;
  projects: { id: string; name: string };
  author: { id: string; full_name: string; email: string };
  reviews: {
    id: string;
    submission_version: number;
    reviewer_role: AppRole;
    from_status: SubmissionStatus;
    to_status: SubmissionStatus;
    decision: string;
    comments: string;
    created_at: string;
    reviewer: { id: string; full_name: string; email: string };
  }[];
}

interface DemoAuditLog {
  id: string;
  actor_id: string | null;
  actor_email: string | null;
  actor_role: AppRole | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  project_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

interface DemoStoreState {
  submissions: DemoSubmission[];
  alerts: {
    id: string;
    project_id: string;
    trigger_type: string;
    historical_project_name: string;
    historical_problem: string;
    original_document_id: string | null;
    current_issue: string;
    historical_solution: string;
    historical_source: string;
    historical_date: string;
    similarity: number;
    rationale: string;
    recommendation: string;
    uncertainty_note: string;
    contradiction_note: string | null;
    match_kind: 'forgotten_solution' | 'contradiction' | 'outdated_record';
    supporting_excerpts: string[];
    status: 'new' | 'reviewed' | 'dismissed';
    created_at: string;
    projects: { id: string; name: string };
  }[];
  auditLogs: DemoAuditLog[];
  notifications: {
    id: string;
    project_id: string;
    alert_id: string;
    title: string;
    message: string;
    is_read: boolean;
    created_at: string;
  }[];
  prefsByUser: Record<string, { forgotten_alerts_enabled: boolean; weekly_digest_enabled: boolean }>;
  conversations: Record<
    string,
    {
      id: string;
      userId: string;
      title: string;
      updated_at: string;
      messages: {
        id: string;
        role: 'user' | 'assistant';
        content: string;
        citations?: unknown[];
        follow_ups?: string[];
        documented_facts?: string[];
        ai_interpretation?: string | null;
        missing_evidence?: string | null;
      }[];
    }
  >;
}

const g = globalThis as unknown as { __echoDemoStore?: DemoStoreState };

function getStore(): DemoStoreState {
  if (!g.__echoDemoStore) {
    g.__echoDemoStore = {
      submissions: [
        {
          id: 'sub-demo-001',
          project_id: DEMO_PROJECTS[0].id,
          author_id: DEMO_USERS.EMPLOYEE.id,
          type: 'report',
          title: 'Atlas Traffic Shadowing Weekly Report [DEMO]',
          content:
            '[DEMO] Validated 25% shadow traffic on Atlas edge gateway with zero dropped requests.',
          file_name: null,
          status: 'SUBMITTED',
          version: 1,
          review_notes: null,
          created_at: '2026-12-03T10:15:00Z',
          updated_at: '2026-12-03T10:15:00Z',
          projects: { id: DEMO_PROJECTS[0].id, name: DEMO_PROJECTS[0].name },
          author: {
            id: DEMO_USERS.EMPLOYEE.id,
            full_name: DEMO_USERS.EMPLOYEE.fullName,
            email: DEMO_USERS.EMPLOYEE.email,
          },
          reviews: [
            {
              id: 'rev-demo-1',
              submission_version: 1,
              reviewer_role: 'EMPLOYEE',
              from_status: 'DRAFT',
              to_status: 'SUBMITTED',
              decision: 'SUBMITTED',
              comments: '[DEMO] Submitted weekly validation report for Manager review.',
              created_at: '2026-12-03T10:15:00Z',
              reviewer: {
                id: DEMO_USERS.EMPLOYEE.id,
                full_name: DEMO_USERS.EMPLOYEE.fullName,
                email: DEMO_USERS.EMPLOYEE.email,
              },
            },
          ],
        },
        {
          id: 'sub-demo-002',
          project_id: DEMO_PROJECTS[2].id,
          author_id: DEMO_USERS.EMPLOYEE.id,
          type: 'project_update',
          title: 'Nimbus Offline Queue Draft [DEMO]',
          content:
            '[DEMO] Working draft proposing exponential backoff for intermittent mobile sync writes.',
          file_name: null,
          status: 'DRAFT',
          version: 1,
          review_notes: null,
          created_at: '2026-12-04T08:30:00Z',
          updated_at: '2026-12-04T08:30:00Z',
          projects: { id: DEMO_PROJECTS[2].id, name: DEMO_PROJECTS[2].name },
          author: {
            id: DEMO_USERS.EMPLOYEE.id,
            full_name: DEMO_USERS.EMPLOYEE.fullName,
            email: DEMO_USERS.EMPLOYEE.email,
          },
          reviews: [],
        },
        {
          id: 'sub-demo-003',
          project_id: DEMO_PROJECTS[1].id,
          author_id: DEMO_USERS.MANAGER.id,
          type: 'decision',
          title: 'Helios Idempotency Key Enforcement [DEMO]',
          content:
            '[DEMO] Approved mandatory deterministic idempotency keys on bulk ingestion batches.',
          file_name: null,
          status: 'APPROVED',
          version: 1,
          review_notes: 'Verified 70% lag reduction in staging replay.',
          created_at: '2026-11-30T14:00:00Z',
          updated_at: '2026-12-01T09:00:00Z',
          projects: { id: DEMO_PROJECTS[1].id, name: DEMO_PROJECTS[1].name },
          author: {
            id: DEMO_USERS.MANAGER.id,
            full_name: DEMO_USERS.MANAGER.fullName,
            email: DEMO_USERS.MANAGER.email,
          },
          reviews: [
            {
              id: 'rev-demo-2',
              submission_version: 1,
              reviewer_role: 'ADMIN',
              from_status: 'UNDER_REVIEW',
              to_status: 'APPROVED',
              decision: 'APPROVED',
              comments: 'Verified 70% lag reduction in staging replay.',
              created_at: '2026-12-01T09:00:00Z',
              reviewer: {
                id: DEMO_USERS.ADMIN.id,
                full_name: DEMO_USERS.ADMIN.fullName,
                email: DEMO_USERS.ADMIN.email,
              },
            },
          ],
        },
      ],
      alerts: demoForgottenAlerts.map((a) => {
        const pid = PROJECT_NAME_TO_ID[a.currentIssueProject] ?? DEMO_PROJECTS[0].id;
        return {
          id: a.id,
          project_id: pid,
          trigger_type: 'problem',
          historical_project_name: `${a.currentIssueProject} [DEMO]`,
          historical_problem: a.currentIssue,
          original_document_id: null,
          current_issue: `[DEMO] ${a.currentIssue}`,
          historical_solution: `[DEMO] ${a.historicalSolution}`,
          historical_source: a.historicalSource,
          historical_date: a.historicalDate,
          similarity: a.similarity,
          rationale: a.rationale,
          recommendation: a.recommendation,
          uncertainty_note:
            'Demo mode sample alert: verify context against original source documents before applying changes.',
          contradiction_note: null,
          match_kind: 'forgotten_solution',
          supporting_excerpts: [a.historicalSolution],
          status: a.status,
          created_at: '2026-12-04T14:22:00Z',
          projects: {
            id: pid,
            name: DEMO_PROJECTS.find((p) => p.id === pid)?.name ?? DEMO_PROJECTS[0].name,
          },
        };
      }),
      auditLogs: [
        {
          id: 'log-demo-1',
          actor_id: DEMO_USERS.ADMIN.id,
          actor_email: DEMO_USERS.ADMIN.email,
          actor_role: 'ADMIN',
          action: 'demo_workspace.initialized',
          resource_type: 'organization',
          resource_id: DEMO_ORG_ID,
          project_id: null,
          metadata: { organization: DEMO_ORG_NAME, isolated: true },
          created_at: '2026-12-04T09:00:00Z',
        },
      ],
      notifications: [
        {
          id: 'notif-demo-1',
          project_id: DEMO_PROJECTS[1].id,
          alert_id: demoForgottenAlerts[0].id,
          title: '[DEMO] Forgotten knowledge match (92%)',
          message:
            'Helios Pipeline [DEMO]: nightly bulk load lag resembles March 2026 idempotency fix.',
          is_read: false,
          created_at: '2026-12-04T14:22:00Z',
        },
      ],
      prefsByUser: {},
      conversations: Object.fromEntries(
        demoConversations.map((c) => [
          c.id,
          {
            id: c.id,
            userId: 'shared-demo',
            title: c.title,
            updated_at: `${c.at}T10:00:00Z`,
            messages: [
              { id: `${c.id}-u`, role: 'user', content: c.title },
              {
                id: `${c.id}-a`,
                role: 'assistant',
                content: cannedAnswer(c.title).text,
                follow_ups: cannedAnswer(c.title).followUps ?? [],
              },
            ],
          },
        ])
      ),
    };
  }
  return g.__echoDemoStore;
}

export function getDemoUserByRole(role: AppRole): AuthContextUser {
  return DEMO_USERS[role];
}

export function getDemoUserById(userId: string): AuthContextUser | null {
  return Object.values(DEMO_USERS).find((u) => u.id === userId) ?? null;
}

export function recordDemoAuditLog(entry: Omit<DemoAuditLog, 'id' | 'created_at'>) {
  const store = getStore();
  store.auditLogs.unshift({
    ...entry,
    id: `log-demo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    created_at: new Date().toISOString(),
  });
  store.auditLogs = store.auditLogs.slice(0, 100);
}

export function getDemoProjectsForUser(user: AuthContextUser) {
  if (user.role === 'ADMIN') return DEMO_PROJECTS;
  return DEMO_PROJECTS.filter((p) => user.projectIds.includes(p.id));
}

export function getDemoDirectory() {
  return Object.values(DEMO_USERS).map((u) => ({
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    department: u.department,
    role: u.role,
    isActive: true,
    createdAt: '2026-10-01T09:00:00Z',
    projects: DEMO_PROJECTS.filter((p) => u.projectIds.includes(p.id)).map((p) => ({
      projectId: p.id,
      projectName: p.name,
      teamRole: u.role === 'MANAGER' ? 'lead' : 'member',
    })),
  }));
}

export function getDemoDocumentsForUser(user: AuthContextUser) {
  const allowedProjectIds = new Set(getDemoProjectsForUser(user).map((p) => p.id));
  return demoDocuments
    .map((d) => {
      const pid = PROJECT_NAME_TO_ID[d.project] ?? DEMO_PROJECTS[0].id;
      const proj = DEMO_PROJECTS.find((p) => p.id === pid) ?? DEMO_PROJECTS[0];
      return {
        id: d.id,
        project_id: pid,
        author_id: DEMO_USERS.MANAGER.id,
        submission_id: null,
        title: `${d.title} [DEMO]`,
        category: d.category,
        summary: d.summary,
        original_filename: `${d.id}.txt`,
        mime_type: 'text/plain',
        size_bytes: d.sizeKb * 1024,
        processing_status: d.status,
        knowledge_record_count: d.knowledgeRecords,
        created_at: `${d.uploadedAt}T10:00:00Z`,
        projects: { id: proj.id, name: proj.name },
        author: { id: DEMO_USERS.MANAGER.id, full_name: d.owner, email: DEMO_USERS.MANAGER.email },
        submission: { id: `sub-${d.id}`, status: 'APPROVED' as SubmissionStatus, version: 1, review_notes: null },
      };
    })
    .filter((d) => allowedProjectIds.has(d.project_id));
}

export function getDemoSubmissionsForUser(user: AuthContextUser) {
  const store = getStore();
  if (user.role === 'ADMIN') return store.submissions;
  return store.submissions.filter((s) => user.projectIds.includes(s.project_id));
}

export function createDemoSubmission(
  user: AuthContextUser,
  input: { projectId: string; type: SubmissionType; title: string; content: string; status: 'DRAFT' | 'SUBMITTED' }
) {
  const store = getStore();
  const proj = DEMO_PROJECTS.find((p) => p.id === input.projectId) ?? DEMO_PROJECTS[0];
  const now = new Date().toISOString();
  const newSub: DemoSubmission = {
    id: `sub-demo-${Date.now()}`,
    project_id: proj.id,
    author_id: user.id,
    type: input.type,
    title: input.title,
    content: input.content,
    file_name: null,
    status: input.status,
    version: 1,
    review_notes: null,
    created_at: now,
    updated_at: now,
    projects: { id: proj.id, name: proj.name },
    author: { id: user.id, full_name: user.fullName, email: user.email },
    reviews:
      input.status === 'SUBMITTED'
        ? [
            {
              id: `rev-${Date.now()}`,
              submission_version: 1,
              reviewer_role: user.role,
              from_status: 'DRAFT',
              to_status: 'SUBMITTED',
              decision: 'SUBMITTED',
              comments: 'Submitted in Demo Mode.',
              created_at: now,
              reviewer: { id: user.id, full_name: user.fullName, email: user.email },
            },
          ]
        : [],
  };
  store.submissions.unshift(newSub);
  return newSub;
}

export function reviewDemoSubmission(
  user: AuthContextUser,
  id: string,
  decision: 'START_REVIEW' | 'APPROVED' | 'REJECTED',
  comments: string
) {
  const store = getStore();
  const sub = store.submissions.find((s) => s.id === id);
  if (!sub) return null;
  const toStatus: SubmissionStatus =
    decision === 'START_REVIEW' ? 'UNDER_REVIEW' : decision;
  const fromStatus = sub.status;
  sub.status = toStatus;
  sub.review_notes = comments || sub.review_notes;
  sub.updated_at = new Date().toISOString();
  sub.reviews.unshift({
    id: `rev-${Date.now()}`,
    submission_version: sub.version,
    reviewer_role: user.role,
    from_status: fromStatus,
    to_status: toStatus,
    decision,
    comments,
    created_at: sub.updated_at,
    reviewer: { id: user.id, full_name: user.fullName, email: user.email },
  });
  return sub;
}

export function getDemoDashboardForUser(user: AuthContextUser) {
  const docs = getDemoDocumentsForUser(user);
  const subs = getDemoSubmissionsForUser(user);
  const alerts = getDemoAlertsForUser(user);
  const projects = getDemoProjectsForUser(user);
  return {
    stats: {
      totalDocuments: docs.length,
      documentsThisWeek: docs.length,
      knowledgeRecords: docs.reduce((acc, d) => acc + d.knowledge_record_count, 0),
      activeProjects: projects.length,
      decisionsStored: demoGraph.nodes.filter((n) => n.type === 'decision').length,
      forgottenDiscoveries: alerts.filter((a) => a.status === 'new').length,
    },
    growthSeries: demoGrowthSeries,
    recentDocuments: docs.slice(0, 5),
    recentActivity: subs.slice(0, 5).map((s) => ({
      id: s.id,
      kind: s.type === 'document' ? 'indexing' : 'query',
      title: `${s.title} (${s.status})`,
      detail: `${s.projects.name} · ${s.type}`,
      at: s.updated_at,
    })),
    recommendations: alerts.slice(0, 3),
  };
}

export function getDemoAlertsForUser(user: AuthContextUser) {
  const store = getStore();
  if (user.role === 'ADMIN') return store.alerts;
  return store.alerts.filter((a) => user.projectIds.includes(a.project_id));
}

export function updateDemoAlertStatus(id: string, status: 'new' | 'reviewed' | 'dismissed') {
  const store = getStore();
  const item = store.alerts.find((a) => a.id === id);
  if (!item) return null;
  item.status = status;
  return item;
}

export function getDemoInsightsForUser(user: AuthContextUser) {
  const docs = getDemoDocumentsForUser(user);
  const subs = getDemoSubmissionsForUser(user);
  return {
    stats: {
      totalDocuments: docs.length,
      knowledgeRecords: docs.reduce((acc, d) => acc + d.knowledge_record_count, 0),
      indexingHealth: 94,
      decisionsStored: demoGraph.nodes.filter((n) => n.type === 'decision').length,
      totalSubmissions: subs.length,
      approvedSubmissions: subs.filter((s) => s.status === 'APPROVED').length,
      pendingSubmissions: subs.filter((s) => ['SUBMITTED', 'UNDER_REVIEW'].includes(s.status)).length,
    },
    growthSeries: demoGrowthSeries,
    categoryBreakdown: demoCategoryBreakdown,
    projectActivity: demoProjectActivity,
  };
}

export function getDemoTimelineForUser(user: AuthContextUser, projectId?: string | null) {
  const allowedNames = new Set(
    getDemoProjectsForUser(user).map((p) => p.name.replace(' [DEMO]', ''))
  );
  return demoTimeline
    .filter((ev) => allowedNames.has(ev.project) || ev.project === 'Governance')
    .filter((ev) => {
      if (!projectId || projectId === 'ALL') return true;
      const proj = DEMO_PROJECTS.find((p) => p.id === projectId);
      return proj ? proj.name.startsWith(ev.project) : true;
    })
    .map((ev) => ({
      id: ev.id,
      date: ev.date,
      title: `${ev.title} [DEMO]`,
      description: ev.description,
      projectId: PROJECT_NAME_TO_ID[ev.project] ?? DEMO_PROJECTS[0].id,
      project: `${ev.project} [DEMO]`,
      kind: ev.kind,
      participants: ev.participants,
    }));
}

export function getDemoGraph() {
  return demoGraph;
}

export function getDemoStore() {
  return getStore();
}
