import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/lib/auth/server';
import { runDiscoveryForTrigger } from '@/lib/rag/discovery';

const scanSchema = z.object({
  projectId: z.string().uuid(),
  problemId: z.string().uuid().optional().nullable(),
  title: z.string().trim().min(3).max(180).optional(),
  description: z.string().trim().min(10).max(4000).optional(),
});

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = scanSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid discovery scan payload.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const auth = await requireApiAuth(request, { projectId: parsed.data.projectId });
  if (!auth.ok) return auth.response;

  let title = parsed.data.title ?? '';
  let description = parsed.data.description ?? '';
  let triggerEntityId: string | null = parsed.data.problemId ?? null;

  if (parsed.data.problemId) {
    const { data: problem } = await auth.supabase
      .from('problems')
      .select('id, title, description')
      .eq('id', parsed.data.problemId)
      .eq('project_id', parsed.data.projectId)
      .maybeSingle();

    if (!problem) {
      return NextResponse.json({ error: 'Problem not found.' }, { status: 404 });
    }
    title = problem.title;
    description = problem.description;
    triggerEntityId = problem.id;
  }

  if (!title || !description) {
    return NextResponse.json(
      { error: 'Provide either problemId or both title and description.' },
      { status: 400 }
    );
  }

  const summary = await runDiscoveryForTrigger({
    organizationId: auth.user.organizationId,
    projectId: parsed.data.projectId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    userProjectIds: auth.user.projectIds,
    triggerType: 'problem',
    triggerEntityId,
    title,
    description,
  });

  return NextResponse.json({ summary });
}
