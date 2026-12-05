import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth, writeAuditLog } from '@/lib/auth/server';
import { runDiscoveryForTrigger } from '@/lib/rag/discovery';

const createDecisionSchema = z.object({
  projectId: z.string().uuid(),
  title: z.string().trim().min(3).max(180),
  rationale: z.string().trim().min(10).max(5000),
  outcome: z.string().trim().max(1000).optional().default(''),
  decisionDate: z.string().optional(),
  participants: z.array(z.string().trim()).optional().default([]),
  status: z.enum(['proposed', 'ratified', 'deferred', 'superseded']).optional().default('proposed'),
});

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = createDecisionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid decision payload.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const auth = await requireApiAuth(request, { projectId: parsed.data.projectId });
  if (!auth.ok) return auth.response;

  const { data: submission, error: subErr } = await auth.supabase
    .from('submissions')
    .insert({
      organization_id: auth.user.organizationId,
      project_id: parsed.data.projectId,
      author_id: auth.user.id,
      type: 'decision',
      title: parsed.data.title,
      content: parsed.data.rationale,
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

  const { data: decision, error } = await auth.supabase
    .from('decisions')
    .insert({
      organization_id: auth.user.organizationId,
      project_id: parsed.data.projectId,
      author_id: auth.user.id,
      submission_id: submission.id,
      title: parsed.data.title,
      rationale: parsed.data.rationale,
      outcome: parsed.data.outcome,
      decision_date: parsed.data.decisionDate || new Date().toISOString().slice(0, 10),
      participants: parsed.data.participants,
      status: parsed.data.status,
    })
    .select('*')
    .single();

  if (error || !decision) {
    await auth.supabase.from('submissions').delete().eq('id', submission.id);
    return NextResponse.json({ error: error?.message || 'Failed to save decision.' }, { status: 400 });
  }

  await auth.supabase
    .from('submissions')
    .update({ entity_id: decision.id })
    .eq('id', submission.id);

  await auth.supabase.from('submission_reviews').insert({
    organization_id: auth.user.organizationId,
    submission_id: submission.id,
    submission_version: submission.version,
    reviewer_id: auth.user.id,
    reviewer_role: auth.user.role,
    from_status: 'DRAFT',
    to_status: 'SUBMITTED',
    decision: 'SUBMITTED',
    comments: 'Decision record submitted.',
  });

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: 'decision.create',
    resourceType: 'decision',
    resourceId: decision.id,
    projectId: parsed.data.projectId,
  });

  const discovery = await runDiscoveryForTrigger({
    organizationId: auth.user.organizationId,
    projectId: parsed.data.projectId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    userProjectIds: auth.user.projectIds,
    triggerType: 'decision',
    triggerEntityId: decision.id,
    title: decision.title,
    description: `${decision.rationale} ${decision.outcome}`.trim(),
    eventDate: decision.decision_date,
  }).catch((err) => {
    console.error('[discovery] Decision trigger failed:', err);
    return null;
  });

  return NextResponse.json({ decision, discovery }, { status: 201 });
}
