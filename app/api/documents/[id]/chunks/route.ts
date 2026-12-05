import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth, writeAuditLog } from '@/lib/auth/server';

const createChunkSchema = z.object({
  title: z.string().trim().min(3).max(160),
  content: z.string().trim().min(10).max(5000),
  recordType: z
    .enum(['summary', 'insight', 'fact', 'transcript_segment'])
    .optional()
    .default('insight'),
});

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = createChunkSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid knowledge record payload.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { data: doc } = await auth.supabase
    .from('documents')
    .select('id, project_id, submission_id, knowledge_record_count')
    .eq('id', params.id)
    .eq('organization_id', auth.user.organizationId)
    .maybeSingle();

  if (!doc) {
    return NextResponse.json({ error: 'Document not found or access denied.' }, { status: 404 });
  }

  const nextIndex = (doc.knowledge_record_count ?? 0);
  const { data: chunk, error } = await auth.supabase
    .from('knowledge_chunks')
    .insert({
      organization_id: auth.user.organizationId,
      project_id: doc.project_id,
      document_id: doc.id,
      submission_id: doc.submission_id,
      author_id: auth.user.id,
      chunk_index: nextIndex,
      title: parsed.data.title,
      content: parsed.data.content,
      record_type: parsed.data.recordType,
    })
    .select('*')
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }

  await auth.supabase
    .from('documents')
    .update({
      knowledge_record_count: nextIndex + 1,
      processing_status: 'indexed',
    })
    .eq('id', doc.id);

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: 'knowledge_chunk.create',
    resourceType: 'knowledge_chunk',
    resourceId: chunk.id,
    projectId: doc.project_id,
  });

  return NextResponse.json({ chunk }, { status: 201 });
}
