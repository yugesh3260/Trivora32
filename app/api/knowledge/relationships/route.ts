import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/lib/auth/server';

const relSchema = z.object({
  projectId: z.string().uuid(),
  sourceType: z.enum(['project', 'employee', 'document', 'decision', 'problem', 'solution']),
  sourceId: z.string().uuid(),
  sourceLabel: z.string().trim().min(1).max(160),
  targetType: z.enum(['project', 'employee', 'document', 'decision', 'problem', 'solution']),
  targetId: z.string().uuid(),
  targetLabel: z.string().trim().min(1).max(160),
  relationshipType: z.string().trim().min(2).max(60).default('related_to'),
});

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = relSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid relationship payload.' }, { status: 400 });
  }

  const auth = await requireApiAuth(request, { projectId: parsed.data.projectId });
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.supabase
    .from('knowledge_relationships')
    .insert({
      organization_id: auth.user.organizationId,
      project_id: parsed.data.projectId,
      source_type: parsed.data.sourceType,
      source_id: parsed.data.sourceId,
      source_label: parsed.data.sourceLabel,
      target_type: parsed.data.targetType,
      target_id: parsed.data.targetId,
      target_label: parsed.data.targetLabel,
      relationship_type: parsed.data.relationshipType,
      created_by: auth.user.id,
    })
    .select('*')
    .single();

  if (error) {
    return NextResponse.json(
      { error: error.message },
      { status: error.code === '23505' ? 409 : 403 }
    );
  }

  return NextResponse.json({ relationship: data }, { status: 201 });
}

export async function DELETE(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');
  if (!id) {
    return NextResponse.json({ error: 'Relationship id is required.' }, { status: 400 });
  }

  const { error } = await auth.supabase
    .from('knowledge_relationships')
    .delete()
    .eq('id', id)
    .eq('organization_id', auth.user.organizationId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }

  return NextResponse.json({ ok: true });
}
