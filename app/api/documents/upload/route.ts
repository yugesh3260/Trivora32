import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth, writeAuditLog } from '@/lib/auth/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { DOCUMENT_CATEGORIES } from '@/lib/auth/rbac';
import {
  computeContentHash,
  sanitizeStorageFilename,
  validateUploadFile,
} from '@/lib/submissions/workflow';
import { ingestDocumentPipeline } from '@/lib/rag/ingest';

const uploadMetaSchema = z.object({
  projectId: z.string().uuid(),
  title: z.string().trim().min(3, 'Title must be at least 3 characters.').max(180),
  category: z.enum(DOCUMENT_CATEGORIES as [string, ...string[]]),
  summary: z.string().trim().max(2000).optional().default(''),
  submissionStatus: z.enum(['DRAFT', 'SUBMITTED']).optional().default('SUBMITTED'),
});

export async function POST(request: Request) {
  const formData = await request.formData().catch(() => null);
  if (!formData) {
    return NextResponse.json({ error: 'Expected multipart/form-data payload.' }, { status: 400 });
  }

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'A valid file is required.' }, { status: 400 });
  }

  const parsedMeta = uploadMetaSchema.safeParse({
    projectId: formData.get('projectId'),
    title: formData.get('title'),
    category: formData.get('category'),
    summary: formData.get('summary') ?? '',
    submissionStatus: formData.get('submissionStatus') ?? 'SUBMITTED',
  });

  if (!parsedMeta.success) {
    return NextResponse.json(
      { error: 'Invalid document metadata.', details: parsedMeta.error.flatten() },
      { status: 400 }
    );
  }

  const auth = await requireApiAuth(request, {
    projectId: parsedMeta.data.projectId,
  });
  if (!auth.ok) return auth.response;

  const fileCheck = validateUploadFile({
    name: file.name,
    type: file.type,
    size: file.size,
  });
  if (!fileCheck.ok) {
    return NextResponse.json({ error: fileCheck.error }, { status: 400 });
  }

  const { projectId, title, category, summary, submissionStatus } = parsedMeta.data;
  const documentId = crypto.randomUUID();
  const safeName = sanitizeStorageFilename(file.name);
  const storagePath = `${auth.user.organizationId}/${projectId}/${documentId}/${safeName}`;
  const contentHash = computeContentHash([projectId, 'document', title, file.name, String(file.size)]);

  const { data: dup } = await auth.supabase
    .from('submissions')
    .select('id, status')
    .eq('project_id', projectId)
    .eq('author_id', auth.user.id)
    .eq('type', 'document')
    .ilike('title', title)
    .in('status', ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW'])
    .maybeSingle();

  if (dup) {
    return NextResponse.json(
      {
        error: `An active document submission titled "${title}" already exists (${dup.status}).`,
        code: 'DUPLICATE_SUBMISSION',
      },
      { status: 409 }
    );
  }

  const fileBuffer = Buffer.from(await file.arrayBuffer());
  const admin = createSupabaseAdminClient();

  const { error: uploadErr } = await admin.storage
    .from('documents')
    .upload(storagePath, fileBuffer, {
      contentType: fileCheck.mime,
      upsert: false,
    });

  if (uploadErr) {
    return NextResponse.json(
      { error: `Storage upload failed: ${uploadErr.message}` },
      { status: 500 }
    );
  }

  const nowIso = new Date().toISOString();
  const { data: submission, error: subErr } = await auth.supabase
    .from('submissions')
    .insert({
      organization_id: auth.user.organizationId,
      project_id: projectId,
      author_id: auth.user.id,
      type: 'document',
      entity_id: documentId,
      title,
      content: summary || `Uploaded document: ${file.name}`,
      file_name: file.name,
      status: submissionStatus,
      content_hash: contentHash,
      submitted_at: submissionStatus === 'SUBMITTED' ? nowIso : null,
    })
    .select('id, status, version')
    .single();

  if (subErr || !submission) {
    await admin.storage.from('documents').remove([storagePath]);
    return NextResponse.json(
      { error: subErr?.message || 'Failed to create submission record.' },
      { status: 400 }
    );
  }

  const { data: document, error: docErr } = await auth.supabase
    .from('documents')
    .insert({
      id: documentId,
      organization_id: auth.user.organizationId,
      project_id: projectId,
      author_id: auth.user.id,
      submission_id: submission.id,
      title,
      category,
      summary: summary || `Original file: ${file.name}`,
      storage_bucket: 'documents',
      storage_path: storagePath,
      original_filename: file.name,
      mime_type: fileCheck.mime,
      size_bytes: file.size,
      processing_status: 'queued',
      knowledge_record_count: 0,
    })
    .select('*')
    .single();

  if (docErr || !document) {
    await auth.supabase.from('submissions').delete().eq('id', submission.id);
    await admin.storage.from('documents').remove([storagePath]);
    return NextResponse.json(
      { error: docErr?.message || 'Failed to save document metadata.' },
      { status: 400 }
    );
  }

  if (submissionStatus === 'SUBMITTED') {
    await auth.supabase.from('submission_reviews').insert({
      organization_id: auth.user.organizationId,
      submission_id: submission.id,
      submission_version: submission.version,
      reviewer_id: auth.user.id,
      reviewer_role: auth.user.role,
      from_status: 'DRAFT',
      to_status: 'SUBMITTED',
      decision: 'SUBMITTED',
      comments: `Uploaded "${file.name}" for review.`,
    });
  }

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: 'document.upload',
    resourceType: 'document',
    resourceId: documentId,
    projectId,
    metadata: {
      originalFilename: file.name,
      sizeBytes: file.size,
      mimeType: fileCheck.mime,
      submissionStatus,
    },
  });

  // Execute full extraction -> overlapping chunking -> Gemini structured extraction -> pgvector embedding pipeline
  const ingestion = await ingestDocumentPipeline({
    documentId,
    organizationId: auth.user.organizationId,
    projectId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    userProjectIds: auth.user.projectIds,
    submissionId: submission.id,
    buffer: fileBuffer,
    mimeType: fileCheck.mime,
    filename: file.name,
    title,
    existingSummary: summary,
  });

  const { data: latestDoc } = await auth.supabase
    .from('documents')
    .select('*')
    .eq('id', documentId)
    .single();

  return NextResponse.json(
    {
      document: latestDoc ?? document,
      submission,
      ingestion,
    },
    { status: 201 }
  );
}
