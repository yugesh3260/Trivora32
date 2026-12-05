import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { ingestDocumentPipeline } from '@/lib/rag/ingest';

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { data: doc, error } = await auth.supabase
    .from('documents')
    .select('*')
    .eq('id', params.id)
    .eq('organization_id', auth.user.organizationId)
    .maybeSingle();

  if (error || !doc) {
    return NextResponse.json({ error: 'Document not found or access denied.' }, { status: 404 });
  }

  const admin = createSupabaseAdminClient();
  const { data: blob, error: dlErr } = await admin.storage
    .from(doc.storage_bucket || 'documents')
    .download(doc.storage_path);

  if (dlErr || !blob) {
    return NextResponse.json(
      { error: dlErr?.message || 'Unable to download stored file for processing.' },
      { status: 500 }
    );
  }

  const buffer = Buffer.from(await blob.arrayBuffer());
  const ingestion = await ingestDocumentPipeline({
    documentId: doc.id,
    organizationId: auth.user.organizationId,
    projectId: doc.project_id,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    userProjectIds: auth.user.projectIds,
    submissionId: doc.submission_id,
    buffer,
    mimeType: doc.mime_type,
    filename: doc.original_filename,
    title: doc.title,
    existingSummary: doc.summary,
  });

  return NextResponse.json({ ingestion });
}
