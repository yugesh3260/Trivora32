import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth, writeAuditLog } from '@/lib/auth/server';
import { embedAndStoreSolution } from '@/lib/rag/discovery';

const createSolutionSchema = z.object({
  projectId: z.string().uuid(),
  problemId: z.string().uuid().optional().nullable(),
  title: z.string().trim().min(3).max(180),
  description: z.string().trim().min(10).max(5000),
});

const patchSolutionSchema = z.object({
  id: z.string().uuid(),
  verified: z.boolean(),
});

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = createSolutionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid solution payload.', details: parsed.error.flatten() },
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
      type: 'solution',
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

  const { data: solution, error } = await auth.supabase
    .from('solutions')
    .insert({
      organization_id: auth.user.organizationId,
      project_id: parsed.data.projectId,
      problem_id: parsed.data.problemId ?? null,
      author_id: auth.user.id,
      submission_id: submission.id,
      title: parsed.data.title,
      description: parsed.data.description,
      verified: false,
    })
    .select('*')
    .single();

  if (error || !solution) {
    await auth.supabase.from('submissions').delete().eq('id', submission.id);
    return NextResponse.json({ error: error?.message || 'Failed to save solution.' }, { status: 400 });
  }

  await auth.supabase
    .from('submissions')
    .update({ entity_id: solution.id })
    .eq('id', submission.id);

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: 'solution.create',
    resourceType: 'solution',
    resourceId: solution.id,
    projectId: parsed.data.projectId,
  });

  await embedAndStoreSolution(
    solution.id,
    solution.title,
    solution.description
  ).catch(() => {});

  return NextResponse.json({ solution }, { status: 201 });
}

export async function PATCH(request: Request) {
  const auth = await requireApiAuth(request, { roles: ['ADMIN', 'MANAGER'] });
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = patchSolutionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid solution update payload.' }, { status: 400 });
  }

  const { data, error } = await auth.supabase
    .from('solutions')
    .update({
      verified: parsed.data.verified,
      verified_by: parsed.data.verified ? auth.user.id : null,
    })
    .eq('id', parsed.data.id)
    .eq('organization_id', auth.user.organizationId)
    .select('*')
    .single();

  if (error || !data) {
    return NextResponse.json({ error: error?.message || 'Solution not found.' }, { status: 403 });
  }

  return NextResponse.json({ solution: data });
}
