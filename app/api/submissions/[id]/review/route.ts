import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth, writeAuditLog } from '@/lib/auth/server';
import { validateReviewAction } from '@/lib/submissions/workflow';
import type { SubmissionStatus } from '@/lib/auth/rbac';
import { isSupabaseServerConfigured } from '@/lib/demo/session';
import {
  getDemoStore,
  reviewDemoSubmission,
} from '@/lib/demo/server-store';

const reviewSchema = z.object({
  decision: z.enum(['START_REVIEW', 'APPROVED', 'REJECTED']),
  reviewNotes: z.string().trim().max(1500).optional().default(''),
});

const DECISION_TO_STATUS: Record<
  'START_REVIEW' | 'APPROVED' | 'REJECTED',
  'UNDER_REVIEW' | 'APPROVED' | 'REJECTED'
> = {
  START_REVIEW: 'UNDER_REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
};

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  const auth = await requireApiAuth(request, { roles: ['ADMIN', 'MANAGER'] });
  if (!auth.ok) return auth.response;

  const submissionId = params.id;
  const body = await request.json().catch(() => null);
  const parsed = reviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid review decision payload.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  if (!isSupabaseServerConfigured()) {
    const sub = getDemoStore().submissions.find((s) => s.id === submissionId);
    if (!sub) {
      return NextResponse.json({ error: 'Submission not found.' }, { status: 404 });
    }
    const targetStatus = DECISION_TO_STATUS[parsed.data.decision];
    const check = validateReviewAction({
      actorRole: auth.user.role,
      actorId: auth.user.id,
      actorProjectIds: auth.user.projectIds,
      submission: {
        project_id: sub.project_id,
        author_id: sub.author_id,
        status: sub.status,
      },
      targetStatus,
      comments: parsed.data.reviewNotes,
    });
    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: check.status });
    }
    const updated = reviewDemoSubmission(
      auth.user,
      submissionId,
      parsed.data.decision,
      parsed.data.reviewNotes
    );
    return NextResponse.json({ submission: updated });
  }

  const { data: submission, error: fetchErr } = await auth.supabase
    .from('submissions')
    .select('id, project_id, author_id, status, version, title, type, entity_id')
    .eq('id', submissionId)
    .eq('organization_id', auth.user.organizationId)
    .maybeSingle();

  if (fetchErr || !submission) {
    return NextResponse.json(
      { error: 'Submission not found or access denied.' },
      { status: 404 }
    );
  }

  const targetStatus = DECISION_TO_STATUS[parsed.data.decision];
  const check = validateReviewAction({
    actorRole: auth.user.role,
    actorId: auth.user.id,
    actorProjectIds: auth.user.projectIds,
    submission: {
      project_id: submission.project_id,
      author_id: submission.author_id,
      status: submission.status as SubmissionStatus,
    },
    targetStatus,
    comments: parsed.data.reviewNotes,
  });

  if (!check.ok) {
    return NextResponse.json({ error: check.error }, { status: check.status });
  }

  const nowIso = new Date().toISOString();
  const updatePayload: Record<string, unknown> = {
    status: targetStatus,
    reviewed_by: auth.user.id,
    reviewed_at: nowIso,
    review_notes: parsed.data.reviewNotes || null,
  };
  if (targetStatus === 'UNDER_REVIEW') {
    updatePayload.under_review_at = nowIso;
  }

  const { data: updated, error: updateErr } = await auth.supabase
    .from('submissions')
    .update(updatePayload)
    .eq('id', submissionId)
    .select('*')
    .single();

  if (updateErr || !updated) {
    return NextResponse.json(
      { error: updateErr?.message || 'Unable to update submission status.' },
      { status: 403 }
    );
  }

  // Record immutable review history entry
  const { error: revErr } = await auth.supabase.from('submission_reviews').insert({
    organization_id: auth.user.organizationId,
    submission_id: submissionId,
    submission_version: submission.version,
    reviewer_id: auth.user.id,
    reviewer_role: auth.user.role,
    from_status: submission.status,
    to_status: targetStatus,
    decision: parsed.data.decision,
    comments: parsed.data.reviewNotes || '',
  });

  if (revErr) {
    return NextResponse.json({ error: revErr.message }, { status: 400 });
  }

  // Sync linked entity status on approval (e.g., decision -> ratified, solution -> verified)
  if (targetStatus === 'APPROVED' && submission.entity_id) {
    if (submission.type === 'decision') {
      await auth.supabase
        .from('decisions')
        .update({ status: 'ratified' })
        .eq('id', submission.entity_id);
    } else if (submission.type === 'solution') {
      await auth.supabase
        .from('solutions')
        .update({ verified: true, verified_by: auth.user.id })
        .eq('id', submission.entity_id);
    }
  }

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: `submission.${targetStatus.toLowerCase()}`,
    resourceType: 'submission',
    resourceId: submissionId,
    projectId: submission.project_id,
    metadata: {
      title: submission.title,
      version: submission.version,
      fromStatus: submission.status,
      toStatus: targetStatus,
      reviewNotes: parsed.data.reviewNotes,
    },
  });

  return NextResponse.json({ submission: updated });
}
