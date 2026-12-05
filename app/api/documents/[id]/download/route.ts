import { NextResponse } from 'next/server';
import { requireApiAuth, writeAuditLog } from '@/lib/auth/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

export async function GET(
  request: Request,
  { params }: { params: { id: string } }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  // RLS on documents verifies org + project membership before signing URL
  const { data: doc, error } = await auth.supabase
    .from('documents')
    .select('id, project_id, storage_bucket, storage_path, original_filename, mime_type')
    .eq('id', params.id)
    .eq('organization_id', auth.user.organizationId)
    .maybeSingle();

  if (error || !doc) {
    return NextResponse.json(
      { error: 'Document not found or access denied.' },
      { status: 404 }
    );
  }

  const admin = createSupabaseAdminClient();
  const { data: signed, error: signErr } = await admin.storage
    .from(doc.storage_bucket || 'documents')
    .createSignedUrl(doc.storage_path, 60, {
      download: doc.original_filename,
    });

  if (signErr || !signed) {
    return NextResponse.json(
      { error: signErr?.message || 'Unable to generate authorized download URL.' },
      { status: 500 }
    );
  }

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: 'document.download',
    resourceType: 'document',
    resourceId: doc.id,
    projectId: doc.project_id,
    metadata: { originalFilename: doc.original_filename },
  });

  return NextResponse.json({
    url: signed.signedUrl,
    originalFilename: doc.original_filename,
    mimeType: doc.mime_type,
  });
}
