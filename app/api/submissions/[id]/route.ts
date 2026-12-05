import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth, writeAuditLog } from '@/lib/auth/server';
import { computeContentHash, isValidTransition } from '@/lib/submissions/workflow';
import type { SubmissionStatus } from '@/lib/auth/rbac';

const updateSubmissionSchema = z.object({
  title: z.string().trim().min(3).max(180).optional(),
  content: z.string().trim().min(10).max(15000).optional(),
  status: z.enum(['DRAFT', 'SUBMITTED']).optional(),
  resubmitComment: z.string().trim().max(1000).optional(),
});

export async function GET(
  request: Request,
  { params }: { params: { id: string } }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { data: submission, error } = await auth.supabase
    .from('submissions')
    .select(
      `
      *,
      projects(id, name),
      author:profiles!submissions_author_id_fkey(id, full_name, email),
      reviewer:profiles!submissions_reviewed_by_fkey(id, full_name, email),
      reviews:submission_reviews(
        id,
        submission_version,
        reviewer_id,
        reviewer_role,
        from_status,
        to_status,
        decision,
        comments,
        created_at,
        reviewer:profiles!submission_reviews_reviewer_id_fkey(id, full_name, email)
      )
    `
    )
    .eq('id', params.id)
    .eq('organization_id', auth.user.organizationId)
    .maybeSingle();

  if (error || !submission) {
    return NextResponse.json({ error: 'Submission not found.' }, { status: 404 });
  }

  return NextResponse.json({ submission });
}

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = updateSubmissionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid submission update payload.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { data: existing } = await auth.supabase
    .from('submissions')
    .select('id, author_id, project_id, type, title, content, status, version')
    .eq('id', params.id)
    .eq('organization_id', auth.user.organizationId)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: 'Submission not found.' }, { status: 404 });
  }

  if (existing.author_id !== auth.user.id && auth.user.role !== 'ADMIN') {
    return NextResponse.json(
      { error: 'Only the author or an administrator can edit this submission.' },
      { status: 403 }
    );
  }

  const currentStatus = existing.status as SubmissionStatus;
  if (!['DRAFT', 'REJECTED'].includes(currentStatus) && auth.user.role !== 'ADMIN') {
    return NextResponse.json(
      { error: `Cannot edit a submission while in ${currentStatus} status.` },
      { status: 409 }
    );
  }

  const targetStatus = parsed.data.status ?? currentStatus;
  if (targetStatus !== currentStatus && !isValidTransition(currentStatus, targetStatus)) {
    return NextResponse.json(
      { error: `Invalid transition from ${currentStatus} to ${targetStatus}.` },
      { status: 409 }
    );
  }

  const nextTitle = parsed.data.title ?? existing.title;
  const nextContent = parsed.data.content ?? existing.content;
  const isResubmitFromRejected = currentStatus === 'REJECTED';

  const updatePayload: Record<string, unknown> = {
    title: nextTitle,
    content: nextContent,
    status: targetStatus,
    content_hash: computeContentHash([
      existing.project_id,
      existing.type,
      nextTitle,
      nextContent,
    ]),
  };

  if (targetStatus === 'SUBMITTED') {
    updatePayload.submitted_at = new Date().toISOString();
  }
  if (isResubmitFromRejected) {
    updatePayload.version = existing.version + 1;
  }

  const { data: updated, error } = await auth.supabase
    .from('submissions')
    .update(updatePayload)
    .eq('id', params.id)
    .select('*')
    .single();

  if (error || !updated) {
    return NextResponse.json(
      { error: error?.message || 'Unable to update submission.' },
      { status: 403 }
    );
  }

  if (targetStatus === 'SUBMITTED') {
    await auth.supabase.from('submission_reviews').insert({
      organization_id: auth.user.organizationId,
      submission_id: updated.id,
      submission_version: updated.version,
      reviewer_id: auth.user.id,
      reviewer_role: auth.user.role,
      from_status: currentStatus,
      to_status: 'SUBMITTED',
      decision: isResubmitFromRejected ? 'RESUBMITTED' : 'SUBMITTED',
      comments:
        parsed.data.resubmitComment?.trim() ||
        (isResubmitFromRejected ? 'Revised and resubmitted after feedback.' : 'Submitted for review.'),
    });
  }

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: isResubmitFromRejected ? 'submission.resubmit' : 'submission.update',
    resourceType: 'submission',
    resourceId: params.id,
    projectId: existing.project_id,
    metadata: { from: currentStatus, to: targetStatus, version: updated.version },
  });

  return NextResponse.json({ submission: updated });
}

export async function DELETE(
  request: Request,
  { params }: { params: { id: string } }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { data: existing } = await auth.supabase
    .from('submissions')
    .select('id, author_id, project_id, status')
    .eq('id', params.id)
    .eq('organization_id', auth.user.organizationId)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: 'Submission not found.' }, { status: 404 });
  }

  if (auth.user.role !== 'ADMIN' && (existing.author_id !== auth.user.id || existing.status !== 'DRAFT')) {
    return NextResponse.json(
      { error: 'Only draft authors or administrators can delete this submission.' },
      { status: 403 }
    );
  }

  const { error } = await auth.supabase
    .from('submissions')
    .delete()
    .eq('id', params.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: 'submission.delete',
    resourceType: 'submission',
    resourceId: params.id,
    projectId: existing.project_id,
  });

  return NextResponse.json({ ok: true });
}
