import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth, writeAuditLog } from '@/lib/auth/server';
import { ingestTextPipeline } from '@/lib/rag/ingest';
import { isGeminiConfigured } from '@/lib/ai/gemini';
import { runDiscoveryForTrigger } from '@/lib/rag/discovery';

const createReportSchema = z.object({
  projectId: z.string().uuid(),
  reportType: z.enum(['report', 'project_update', 'meeting_transcript']),
  title: z.string().trim().min(3).max(180),
  summary: z.string().trim().max(500).optional().default(''),
  body: z.string().trim().min(10).max(25000),
  participants: z.array(z.string().trim()).optional().default([]),
  eventDate: z.string().optional(),
  submissionStatus: z.enum(['DRAFT', 'SUBMITTED']).optional().default('SUBMITTED'),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get('projectId');
  const reportType = searchParams.get('reportType');

  let query = auth.supabase
    .from('reports')
    .select(
      `
      *,
      projects(id, name),
      author:profiles!reports_author_id_fkey(id, full_name, email),
      submission:submissions!reports_submission_id_fkey(id, status, version)
    `
    )
    .eq('organization_id', auth.user.organizationId)
    .order('event_date', { ascending: false });

  if (projectId && projectId !== 'ALL') query = query.eq('project_id', projectId);
  if (reportType && reportType !== 'ALL') query = query.eq('report_type', reportType);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ reports: data ?? [] });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = createReportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid report payload.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const auth = await requireApiAuth(request, { projectId: parsed.data.projectId });
  if (!auth.ok) return auth.response;

  const {
    projectId,
    reportType,
    title,
    summary,
    body: reportBody,
    participants,
    eventDate,
    submissionStatus,
  } = parsed.data;

  const { data: submission, error: subErr } = await auth.supabase
    .from('submissions')
    .insert({
      organization_id: auth.user.organizationId,
      project_id: projectId,
      author_id: auth.user.id,
      type: reportType,
      title,
      content: reportBody,
      status: submissionStatus,
      submitted_at: submissionStatus === 'SUBMITTED' ? new Date().toISOString() : null,
    })
    .select('id, version')
    .single();

  if (subErr || !submission) {
    return NextResponse.json(
      { error: subErr?.message || 'Unable to create submission.' },
      { status: subErr?.code === '23505' ? 409 : 403 }
    );
  }

  const { data: report, error } = await auth.supabase
    .from('reports')
    .insert({
      organization_id: auth.user.organizationId,
      project_id: projectId,
      author_id: auth.user.id,
      submission_id: submission.id,
      report_type: reportType,
      title,
      summary: summary || reportBody.slice(0, 220),
      body: reportBody,
      participants,
      event_date: eventDate || new Date().toISOString().slice(0, 10),
    })
    .select('*')
    .single();

  if (error || !report) {
    await auth.supabase.from('submissions').delete().eq('id', submission.id);
    return NextResponse.json({ error: error?.message || 'Failed to save report.' }, { status: 400 });
  }

  await auth.supabase
    .from('submissions')
    .update({ entity_id: report.id })
    .eq('id', submission.id);

  if (submissionStatus === 'SUBMITTED') {
    await auth.supabase.from('submission_reviews').insert({
      organization_id: auth.user.organizationId,
      submission_id: submission.id,
      submission_version: submission.version,
      reviewer_id: auth.user.id,
      reviewer_role: auth.user.role,
      from_status: 'DRAFT',
      to_status: 'SUBMITTED',
      decision: 'SUBMITTED',
      comments: `${reportType} submitted for review.`,
    });
  }

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: 'report.create',
    resourceType: 'report',
    resourceId: report.id,
    projectId,
    metadata: { reportType, title, submissionStatus },
  });

  let ingestion = null;
  let discovery = null;
  if (isGeminiConfigured()) {
    ingestion = await ingestTextPipeline({
      reportId: report.id,
      organizationId: auth.user.organizationId,
      projectId,
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.user.role,
      userProjectIds: auth.user.projectIds,
      submissionId: submission.id,
      sourceType: reportType === 'meeting_transcript' ? 'meeting_transcript' : 'report',
      title,
      text: reportBody,
    });

    discovery = await runDiscoveryForTrigger({
      organizationId: auth.user.organizationId,
      projectId,
      actorId: auth.user.id,
      actorEmail: auth.user.email,
      actorRole: auth.user.role,
      userProjectIds: auth.user.projectIds,
      triggerType:
        reportType === 'meeting_transcript'
          ? 'technical_discussion'
          : reportType === 'project_update'
            ? 'project_update'
            : 'report',
      triggerEntityId: report.id,
      title,
      description: reportBody.slice(0, 2000),
      eventDate: report.event_date,
    }).catch(() => null);
  }

  return NextResponse.json({ report, ingestion, discovery }, { status: 201 });
}
