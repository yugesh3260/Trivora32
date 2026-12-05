import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth, writeAuditLog } from '@/lib/auth/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { DOCUMENT_CATEGORIES } from '@/lib/auth/rbac';
import { isSupabaseServerConfigured } from '@/lib/demo/session';
import { getDemoDocumentsForUser } from '@/lib/demo/server-store';

const updateDocSchema = z.object({
  title: z.string().trim().min(3).max(180).optional(),
  category: z.enum(DOCUMENT_CATEGORIES as [string, ...string[]]).optional(),
  summary: z.string().trim().max(2000).optional(),
});

export async function GET(
  request: Request,
  { params }: { params: { id: string } }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (!isSupabaseServerConfigured()) {
    const doc = getDemoDocumentsForUser(auth.user).find((d) => d.id === params.id);
    if (!doc) {
      return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
    }
    return NextResponse.json({
      document: doc,
      chunks: [
        {
          id: `chunk-${doc.id}`,
          chunk_index: 0,
          title: `${doc.title} · Summary`,
          content: doc.summary,
          section_ref: 'Demo Excerpt',
          record_type: 'summary',
          created_at: doc.created_at,
        },
      ],
    });
  }

  const { data: document, error } = await auth.supabase
    .from('documents')
    .select(
      `
      *,
      projects(id, name),
      author:profiles!documents_author_id_fkey(id, full_name, email),
      submission:submissions!documents_submission_id_fkey(id, status, version, review_notes)
    `
    )
    .eq('id', params.id)
    .eq('organization_id', auth.user.organizationId)
    .maybeSingle();

  if (error || !document) {
    return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
  }

  const { data: chunks } = await auth.supabase
    .from('knowledge_chunks')
    .select('id, chunk_index, title, content, record_type, created_at')
    .eq('document_id', params.id)
    .order('chunk_index', { ascending: true });

  return NextResponse.json({ document, chunks: chunks ?? [] });
}

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = updateDocSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid document update payload.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { data: existing } = await auth.supabase
    .from('documents')
    .select('id, project_id, author_id, submission_id')
    .eq('id', params.id)
    .eq('organization_id', auth.user.organizationId)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
  }

  const canManage =
    auth.user.role === 'ADMIN' ||
    (auth.user.role === 'MANAGER' && auth.user.projectIds.includes(existing.project_id)) ||
    existing.author_id === auth.user.id;

  if (!canManage) {
    return NextResponse.json({ error: 'Forbidden: cannot edit this document.' }, { status: 403 });
  }

  const { data: updated, error } = await auth.supabase
    .from('documents')
    .update(parsed.data)
    .eq('id', params.id)
    .select('*')
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }

  if (existing.submission_id && parsed.data.title) {
    await auth.supabase
      .from('submissions')
      .update({
        title: parsed.data.title,
        content: parsed.data.summary,
      })
      .eq('id', existing.submission_id);
  }

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: 'document.update',
    resourceType: 'document',
    resourceId: params.id,
    projectId: existing.project_id,
    metadata: parsed.data,
  });

  return NextResponse.json({ document: updated });
}

export async function DELETE(
  request: Request,
  { params }: { params: { id: string } }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { data: existing } = await auth.supabase
    .from('documents')
    .select('id, project_id, author_id, storage_bucket, storage_path, original_filename, submission_id')
    .eq('id', params.id)
    .eq('organization_id', auth.user.organizationId)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
  }

  if (auth.user.role !== 'ADMIN' && existing.author_id !== auth.user.id) {
    return NextResponse.json(
      { error: 'Only the document owner or an administrator can delete this document.' },
      { status: 403 }
    );
  }

  const { error: delErr } = await auth.supabase
    .from('documents')
    .delete()
    .eq('id', params.id);

  if (delErr) {
    return NextResponse.json({ error: delErr.message }, { status: 403 });
  }

  const admin = createSupabaseAdminClient();
  await admin.storage.from(existing.storage_bucket || 'documents').remove([existing.storage_path]);

  if (existing.submission_id) {
    await admin.from('submissions').delete().eq('id', existing.submission_id);
  }

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: 'document.delete',
    resourceType: 'document',
    resourceId: params.id,
    projectId: existing.project_id,
    metadata: { originalFilename: existing.original_filename },
  });

  return NextResponse.json({ ok: true });
}
