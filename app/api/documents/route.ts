import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/server';
import { isSupabaseServerConfigured } from '@/lib/demo/session';
import { getDemoDocumentsForUser } from '@/lib/demo/server-store';

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get('projectId');
  const category = searchParams.get('category');

  if (!isSupabaseServerConfigured()) {
    let docs = getDemoDocumentsForUser(auth.user);
    if (projectId && projectId !== 'ALL') docs = docs.filter((d) => d.project_id === projectId);
    if (category && category !== 'All') docs = docs.filter((d) => d.category === category);
    return NextResponse.json({ documents: docs });
  }

  let query = auth.supabase
    .from('documents')
    .select(
      `
      id,
      project_id,
      author_id,
      submission_id,
      title,
      category,
      summary,
      storage_bucket,
      storage_path,
      original_filename,
      mime_type,
      size_bytes,
      processing_status,
      knowledge_record_count,
      created_at,
      updated_at,
      projects(id, name),
      author:profiles!documents_author_id_fkey(id, full_name, email, department),
      submission:submissions!documents_submission_id_fkey(id, status, version, review_notes)
    `
    )
    .eq('organization_id', auth.user.organizationId)
    .order('created_at', { ascending: false });

  if (projectId && projectId !== 'ALL') {
    query = query.eq('project_id', projectId);
  }
  if (category && category !== 'All') {
    query = query.eq('category', category);
  }

  const { data, error } = await query;

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ documents: data ?? [] });
}
