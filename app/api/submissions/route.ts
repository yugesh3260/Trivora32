import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth, writeAuditLog } from '@/lib/auth/server';
import { computeContentHash } from '@/lib/submissions/workflow';
import { isSupabaseServerConfigured } from '@/lib/demo/session';
import {
  createDemoSubmission,
  getDemoSubmissionsForUser,
} from '@/lib/demo/server-store';

const createSubmissionSchema = z.object({
  projectId: z.string().uuid(),
  type: z.enum([
    'document',
    'report',
    'project_update',
    'meeting_transcript',
    'decision',
    'problem',
    'solution',
    'knowledge_record',
  ]),
  title: z.string().trim().min(3, 'Title must be at least 3 characters.').max(180),
  content: z.string().trim().min(10, 'Content must be at least 10 characters.').max(15000),
  fileName: z.string().trim().max(255).optional().nullable(),
  status: z.enum(['DRAFT', 'SUBMITTED']).optional().default('SUBMITTED'),
  participants: z.array(z.string().trim()).optional().default([]),
  severity: z.enum(['low', 'medium', 'high', 'critical']).optional().default('medium'),
  outcome: z.string().trim().max(1000).optional().default(''),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (!isSupabaseServerConfigured()) {
    const { searchParams } = new URL(request.url);
    const projectId = searchParams.get('projectId');
    const status = searchParams.get('status');
    const mineOnly = searchParams.get('mine') === 'true';
    let list = getDemoSubmissionsForUser(auth.user);
    if (projectId && projectId !== 'ALL') list = list.filter((s) => s.project_id === projectId);
    if (status && status !== 'ALL') list = list.filter((s) => s.status === status);
    if (mineOnly) list = list.filter((s) => s.author_id === auth.user.id);
    return NextResponse.json({ submissions: list });
  }

  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get('projectId');
  const status = searchParams.get('status');
  const type = searchParams.get('type');
  const mineOnly = searchParams.get('mine') === 'true';

  let query = auth.supabase
    .from('submissions')
    .select(
      `
      id,
      project_id,
      author_id,
      type,
      entity_id,
      title,
      content,
      file_name,
      status,
      version,
      submitted_at,
      under_review_at,
      reviewed_by,
      reviewed_at,
      review_notes,
      created_at,
      updated_at,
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
    .eq('organization_id', auth.user.organizationId)
    .order('updated_at', { ascending: false });

  if (projectId && projectId !== 'ALL') query = query.eq('project_id', projectId);
  if (status && status !== 'ALL') query = query.eq('status', status);
  if (type && type !== 'ALL') query = query.eq('type', type);
  if (mineOnly) query = query.eq('author_id', auth.user.id);

  const { data, error } = await query;

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ submissions: data ?? [] });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = createSubmissionSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid submission payload.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const auth = await requireApiAuth(request, {
    projectId: parsed.data.projectId,
  });
  if (!auth.ok) return auth.response;

  const { projectId, type, title, content, fileName, status, participants, severity, outcome } =
    parsed.data;

  if (!isSupabaseServerConfigured()) {
    const submission = createDemoSubmission(auth.user, {
      projectId,
      type,
      title,
      content,
      status,
    });
    await writeAuditLog({
      organizationId: auth.user.organizationId,
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.user.role,
      action: 'submission.create',
      resourceType: 'submission',
      resourceId: submission.id,
      projectId,
      metadata: { type, status, title, demo: true },
    });
    return NextResponse.json({ submission }, { status: 201 });
  }

  // Duplicate active submission guard
  const { data: existingDup } = await auth.supabase
    .from('submissions')
    .select('id, status')
    .eq('project_id', projectId)
    .eq('author_id', auth.user.id)
    .eq('type', type)
    .ilike('title', title)
    .in('status', ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW'])
    .maybeSingle();

  if (existingDup) {
    return NextResponse.json(
      {
        error: `Duplicate active submission "${title}" already exists in status ${existingDup.status}.`,
        code: 'DUPLICATE_SUBMISSION',
      },
      { status: 409 }
    );
  }

  const nowIso = new Date().toISOString();
  const contentHash = computeContentHash([projectId, type, title, content]);

  const { data: submission, error } = await auth.supabase
    .from('submissions')
    .insert({
      organization_id: auth.user.organizationId,
      project_id: projectId,
      author_id: auth.user.id,
      type,
      title,
      content,
      file_name: fileName ?? null,
      status,
      content_hash: contentHash,
      submitted_at: status === 'SUBMITTED' ? nowIso : null,
    })
    .select('id, project_id, author_id, type, title, status, version, created_at')
    .single();

  if (error || !submission) {
    return NextResponse.json(
      { error: error?.message || 'Unable to create submission.' },
      { status: error?.code === '23505' ? 409 : 403 }
    );
  }

  // Create linked domain record so reports/decisions/problems/solutions/chunks stay relational
  let entityId: string | null = null;
  if (type === 'report' || type === 'project_update' || type === 'meeting_transcript') {
    const { data: rep } = await auth.supabase
      .from('reports')
      .insert({
        organization_id: auth.user.organizationId,
        project_id: projectId,
        author_id: auth.user.id,
        submission_id: submission.id,
        report_type: type,
        title,
        summary: content.slice(0, 240),
        body: content,
        participants,
      })
      .select('id')
      .single();
    entityId = rep?.id ?? null;
  } else if (type === 'decision') {
    const { data: dec } = await auth.supabase
      .from('decisions')
      .insert({
        organization_id: auth.user.organizationId,
        project_id: projectId,
        author_id: auth.user.id,
        submission_id: submission.id,
        title,
        rationale: content,
        outcome,
        participants,
        status: 'proposed',
      })
      .select('id')
      .single();
    entityId = dec?.id ?? null;
  } else if (type === 'problem') {
    const { data: prob } = await auth.supabase
      .from('problems')
      .insert({
        organization_id: auth.user.organizationId,
        project_id: projectId,
        author_id: auth.user.id,
        submission_id: submission.id,
        title,
        description: content,
        severity,
        status: 'open',
      })
      .select('id')
      .single();
    entityId = prob?.id ?? null;
  } else if (type === 'solution') {
    const { data: sol } = await auth.supabase
      .from('solutions')
      .insert({
        organization_id: auth.user.organizationId,
        project_id: projectId,
        author_id: auth.user.id,
        submission_id: submission.id,
        title,
        description: content,
        verified: false,
      })
      .select('id')
      .single();
    entityId = sol?.id ?? null;
  } else if (type === 'knowledge_record') {
    const { data: chunk } = await auth.supabase
      .from('knowledge_chunks')
      .insert({
        organization_id: auth.user.organizationId,
        project_id: projectId,
        submission_id: submission.id,
        author_id: auth.user.id,
        title,
        content,
        record_type: 'insight',
      })
      .select('id')
      .single();
    entityId = chunk?.id ?? null;
  }

  if (entityId) {
    await auth.supabase
      .from('submissions')
      .update({ entity_id: entityId })
      .eq('id', submission.id);
  }

  if (status === 'SUBMITTED') {
    await auth.supabase.from('submission_reviews').insert({
      organization_id: auth.user.organizationId,
      submission_id: submission.id,
      submission_version: submission.version,
      reviewer_id: auth.user.id,
      reviewer_role: auth.user.role,
      from_status: 'DRAFT',
      to_status: 'SUBMITTED',
      decision: 'SUBMITTED',
      comments: 'Initial submission.',
    });
  }

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: 'submission.create',
    resourceType: 'submission',
    resourceId: submission.id,
    projectId: submission.project_id,
    metadata: { type, status, title, entityId },
  });

  return NextResponse.json({ submission: { ...submission, entity_id: entityId } }, { status: 201 });
}
