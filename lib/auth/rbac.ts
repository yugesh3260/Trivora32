export type AppRole = 'ADMIN' | 'MANAGER' | 'EMPLOYEE';

export type SubmissionType =
  | 'document'
  | 'report'
  | 'project_update'
  | 'meeting_transcript'
  | 'decision'
  | 'problem'
  | 'solution'
  | 'knowledge_record';

export type SubmissionStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'APPROVED'
  | 'REJECTED';

export type DocumentCategory =
  | 'Meeting Transcript'
  | 'Project Report'
  | 'Technical Discussion'
  | 'Decision Record'
  | 'Policy'
  | 'Research Notes';

export const DOCUMENT_CATEGORIES: DocumentCategory[] = [
  'Meeting Transcript',
  'Project Report',
  'Technical Discussion',
  'Decision Record',
  'Policy',
  'Research Notes',
];

export const MAX_DOCUMENT_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

export const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
]);

export const ALLOWED_DOCUMENT_EXTENSIONS = new Set([
  'pdf',
  'docx',
  'txt',
  'md',
  'csv',
  'json',
]);

export interface AuthContextUser {
  id: string;
  email: string;
  fullName: string;
  department: string;
  isActive: boolean;
  organizationId: string;
  organizationName: string;
  isDemo: boolean;
  role: AppRole;
  projectIds: string[];
}

export const ALL_ROLES: AppRole[] = ['ADMIN', 'MANAGER', 'EMPLOYEE'];

export const ROLE_META: Record<
  AppRole,
  { label: string; description: string; badgeClass: string }
> = {
  ADMIN: {
    label: 'Admin',
    description:
      'Full organization administration, user & role management, project oversight, approvals, analytics and audit logs.',
    badgeClass: 'border-primary/40 bg-primary/10 text-primary',
  },
  MANAGER: {
    label: 'Manager',
    description:
      'Assigned project & team management, scoped submission approvals, team analytics and authorized knowledge access.',
    badgeClass: 'border-accent/40 bg-accent/10 text-accent',
  },
  EMPLOYEE: {
    label: 'Employee',
    description:
      'Assigned project access, document uploads, report & update submissions, and AI Knowledge Assistant access.',
    badgeClass: 'border-success/40 bg-success/10 text-success',
  },
};

export const SUBMISSION_STATUS_META: Record<
  SubmissionStatus,
  { label: string; badgeClass: string }
> = {
  DRAFT: {
    label: 'Draft',
    badgeClass: 'border-border text-muted-foreground bg-secondary/40',
  },
  SUBMITTED: {
    label: 'Submitted',
    badgeClass: 'border-primary/40 text-primary bg-primary/10',
  },
  UNDER_REVIEW: {
    label: 'Under Review',
    badgeClass: 'border-warning/40 text-warning bg-warning/10',
  },
  APPROVED: {
    label: 'Approved',
    badgeClass: 'border-success/40 text-success bg-success/10',
  },
  REJECTED: {
    label: 'Rejected',
    badgeClass: 'border-destructive/40 text-destructive bg-destructive/10',
  },
};

export const SUBMISSION_TYPE_LABELS: Record<SubmissionType, string> = {
  document: 'Document',
  report: 'Report',
  project_update: 'Project Update',
  meeting_transcript: 'Meeting Transcript',
  decision: 'Decision',
  problem: 'Problem',
  solution: 'Solution',
  knowledge_record: 'Knowledge Record',
};

export const ROUTE_ROLES: { prefix: string; roles: AppRole[] }[] = [
  { prefix: '/admin', roles: ['ADMIN'] },
  { prefix: '/insights', roles: ['ADMIN', 'MANAGER'] },
];

export function canAccessRoute(role: AppRole, pathname: string): boolean {
  const rule = ROUTE_ROLES.find(
    (r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`)
  );
  if (!rule) return true;
  return rule.roles.includes(role);
}

export function getInitials(fullName?: string | null, email?: string | null): string {
  const source = (fullName || '').trim() || (email || '').split('@')[0] || 'U';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function sanitizeRedirectPath(raw: string | null | undefined): string {
  if (!raw) return '/';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return '/';
  }
  return trimmed;
}
