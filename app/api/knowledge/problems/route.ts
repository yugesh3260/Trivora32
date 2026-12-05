import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth, writeAuditLog } from '@/lib/auth/server';
import { runDiscoveryForTrigger } from '@/lib/rag/discovery';

const createProblemSchema = z.object({
  projectId: z.string().uuid(),
  title: z.string().trim().min(3).max(180),
  description: z.string().trim().min(10).max(5000),
  severity: z.enum(['low', 'medium', 'high', 'critical']).optional().default('medium'),
  status: z.enum(['open', 'investigating', 'resolved']).optional().default('open'),
});

const patchProblemSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['open', 'investigating', 'resolved']).optional(),
  severity: z.enum(['low', 'medium', 'high', 'critical']).optional(),
});

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = createProblemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid problem payload.', details: parsed.error.flatten() },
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
      type: 'problem',
      title: parsed.data.title,
      content: parsed.data.description,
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

  const { data: problem, error } = await auth.supabase
    .from('problems')
    .insert({
      organization_id: auth.user.organizationId,
      project_id: parsed.data.projectId,
      author_id: auth.user.id,
      submission_id: submission.id,
      title: parsed.data.title,
      description: parsed.data.description,
      severity: parsed.data.severity,
      status: parsed.data.status,
    })
    .select('*')
    .single();

  if (error || !problem) {
    await auth.supabase.from('submissions').delete().eq('id', submission.id);
    return NextResponse.json({ error: error?.message || 'Failed to save problem.' }, { status: 400 });
  }

  await auth.supabase
    .from('submissions')
    .update({ entity_id: problem.id })
    .eq('id', submission.id);

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: 'problem.create',
    resourceType: 'problem',
    resourceId: problem.id,
    projectId: parsed.data.projectId,
  });

  const discovery = await runDiscoveryForTrigger({
    organizationId: auth.user.organizationId,
    projectId: parsed.data.projectId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    userProjectIds: auth.user.projectIds,
    triggerType: 'problem',
    triggerEntityId: problem.id,
    title: problem.title,
    description: problem.description,
    eventDate: problem.reported_date,
  }).catch((err) => {
    console.error('[discovery] Problem trigger failed:', err);
    return null;
  });

  return NextResponse.json({ problem, discovery }, { status: 201 });
}

export async function PATCH(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = patchProblemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid problem update payload.' }, { status: 400 });
  }

  const { id, ...patch } = parsed.data;
  const { data, error } = await auth.supabase
    .from('problems')
    .update(patch)
    .eq('id', id)
    .eq('organization_id', auth.user.organizationId)
    .select('*')
    .single();

  if (error || !data) {
    return NextResponse.json({ error: error?.message || 'Problem not found.' }, { status: 403 });
  }

  return NextResponse.json({ problem: data });
}
