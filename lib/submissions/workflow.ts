import crypto from 'node:crypto';
import type { AppRole, SubmissionStatus } from '@/lib/auth/rbac';
import {
  ALLOWED_DOCUMENT_EXTENSIONS,
  ALLOWED_DOCUMENT_MIME_TYPES,
  MAX_DOCUMENT_SIZE_BYTES,
} from '@/lib/auth/rbac';

const ALLOWED_TRANSITIONS: Record<SubmissionStatus, SubmissionStatus[]> = {
  DRAFT: ['DRAFT', 'SUBMITTED'],
  SUBMITTED: ['UNDER_REVIEW', 'APPROVED', 'REJECTED'],
  UNDER_REVIEW: ['APPROVED', 'REJECTED'],
  APPROVED: [],
  REJECTED: ['DRAFT', 'SUBMITTED'],
};

export function isValidTransition(
  from: SubmissionStatus,
  to: SubmissionStatus
): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function validateReviewAction(params: {
  actorRole: AppRole;
  actorId: string;
  actorProjectIds: string[];
  submission: {
    project_id: string;
    author_id: string;
    status: SubmissionStatus;
  };
  targetStatus: 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED';
  comments?: string;
}): { ok: true } | { ok: false; status: number; error: string } {
  const { actorRole, actorId, actorProjectIds, submission, targetStatus, comments } =
    params;

  if (actorRole === 'EMPLOYEE') {
    return {
      ok: false,
      status: 403,
      error: 'Employees cannot review, approve, or reject submissions.',
    };
  }

  if (actorRole === 'MANAGER') {
    if (!actorProjectIds.includes(submission.project_id)) {
      return {
        ok: false,
        status: 403,
        error: 'Managers can only review submissions within their assigned projects.',
      };
    }
    if (submission.author_id === actorId) {
      return {
        ok: false,
        status: 403,
        error: 'Managers cannot approve or reject their own submissions.',
      };
    }
  }

  if (!isValidTransition(submission.status, targetStatus)) {
    return {
      ok: false,
      status: 409,
      error: `Invalid workflow transition from ${submission.status} to ${targetStatus}.`,
    };
  }

  if (targetStatus === 'REJECTED' && (!comments || comments.trim().length < 5)) {
    return {
      ok: false,
      status: 400,
      error: 'A rejection comment of at least 5 characters is required.',
    };
  }

  return { ok: true };
}

export function computeContentHash(parts: (string | null | undefined)[]): string {
  const normalized = parts.map((p) => (p ?? '').trim().toLowerCase()).join('|');
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

export function sanitizeStorageFilename(originalName: string): string {
  const base = originalName.split(/[/\\]/).pop() || 'document';
  const cleaned = base
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 140);
  return cleaned || 'document';
}

export function validateUploadFile(file: {
  name: string;
  type: string;
  size: number;
}): { ok: true; ext: string; mime: string } | { ok: false; error: string } {
  if (!file || file.size <= 0) {
    return { ok: false, error: 'Uploaded file is empty.' };
  }
  if (file.size > MAX_DOCUMENT_SIZE_BYTES) {
    return { ok: false, error: 'File exceeds the 25 MB upload limit.' };
  }

  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!ALLOWED_DOCUMENT_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      error: 'Unsupported file extension. Allowed: PDF, DOCX, TXT, MD, CSV, JSON.',
    };
  }

  const mime = (file.type || '').toLowerCase();
  // Browsers sometimes report .md or .csv with empty or text/plain MIME
  const fallbackMimeMap: Record<string, string> = {
    pdf: 'application/pdf',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    txt: 'text/plain',
    md: 'text/markdown',
    csv: 'text/csv',
    json: 'application/json',
  };
  const resolvedMime =
    mime && ALLOWED_DOCUMENT_MIME_TYPES.has(mime) ? mime : fallbackMimeMap[ext];

  if (!resolvedMime || !ALLOWED_DOCUMENT_MIME_TYPES.has(resolvedMime)) {
    return {
      ok: false,
      error: 'Unsupported MIME type. Allowed: PDF, DOCX, TXT, MD, CSV, JSON.',
    };
  }

  return { ok: true, ext, mime: resolvedMime };
}
