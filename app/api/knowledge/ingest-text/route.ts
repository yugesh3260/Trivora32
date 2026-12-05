import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth, writeAuditLog } from '@/lib/auth/server';
import { ingestTextPipeline } from '@/lib/rag/ingest';
import { runDiscoveryForTrigger } from '@/lib/rag/discovery';

const manualIngestSchema = z.object({
  projectId: z.string().uuid(),
  sourceType: z.enum(['meeting_transcript', 'report', 'manual_text']).default('manual_text'),
  title: z.string().trim().min(3).max(180),
  content: z.string().trim().min(20, 'Please enter at least 20 characters of content.').max(30000),
  participants: z.array(z.string().trim()).optional().default([]),
});

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = manualIngestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid text ingestion payload.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const auth = await requireApiAuth(request, { projectId: parsed.data.projectId });
  if (!auth.ok) return auth.response;

  const { projectId, sourceType, title, content, participants } = parsed.data;
  const reportType = sourceType === 'meeting_transcript' ? 'meeting_transcript' : 'report';

  const { data: submission, error: subErr } = await auth.supabase
    .from('submissions')
    .insert({
      organization_id: auth.user.organizationId,
      project_id: projectId,
      author_id: auth.user.id,
      type: reportType,
      title,
      content,
      status: 'SUBMITTED',
      submitted_at: new Date().toISOString(),
    })
    .select('id, version')
    .single();

  if (subErr || !submission) {
    return NextResponse.json(
      { error: subErr?.message || 'Unable to create submission.' },
      { status: subErr?.code === '23505' ? 409 : 403 }
    );
  }

  const { data: report, error: repErr } = await auth.supabase
    .from('reports')
    .insert({
      organization_id: auth.user.organizationId,
      project_id: projectId,
      author_id: auth.user.id,
      submission_id: submission.id,
      report_type: reportType,
      title,
      summary: content.slice(0, 220),
      body: content,
      participants,
    })
    .select('*')
    .single();

  if (repErr || !report) {
    await auth.supabase.from('submissions').delete().eq('id', submission.id);
    return NextResponse.json({ error: repErr?.message || 'Failed to save entry.' }, { status: 400 });
  }

  await auth.supabase
    .from('submissions')
    .update({ entity_id: report.id })
    .eq('id', submission.id);

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: 'knowledge.ingest_text',
    resourceType: 'report',
    resourceId: report.id,
    projectId,
    metadata: { sourceType, title },
  });

  const ingestion = await ingestTextPipeline({
    reportId: report.id,
    organizationId: auth.user.organizationId,
    projectId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    userProjectIds: auth.user.projectIds,
    submissionId: submission.id,
    sourceType,
    title,
    text: content,
  });

  const discovery = await runDiscoveryForTrigger({
    organizationId: auth.user.organizationId,
    projectId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    userProjectIds: auth.user.projectIds,
    triggerType:
      sourceType === 'meeting_transcript' ? 'technical_discussion' : 'report',
    triggerEntityId: report.id,
    title,
    description: content.slice(0, 2000),
  }).catch(() => null);

  return NextResponse.json({ report, submission, ingestion, discovery }, { status: 201 });
}
