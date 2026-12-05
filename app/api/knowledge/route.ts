import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/server';
import { isSupabaseServerConfigured } from '@/lib/demo/session';

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({
      decisions: [],
      problems: [],
      solutions: [],
      reports: [],
      chunks: [],
      relationships: [],
    });
  }

  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get('projectId');
  const hasProjectFilter = Boolean(projectId && projectId !== 'ALL');

  let decQuery = auth.supabase
    .from('decisions')
    .select('*, projects(id, name)')
    .eq('organization_id', auth.user.organizationId)
    .order('decision_date', { ascending: false });
  let probQuery = auth.supabase
    .from('problems')
    .select('*, projects(id, name)')
    .eq('organization_id', auth.user.organizationId)
    .order('reported_date', { ascending: false });
  let solQuery = auth.supabase
    .from('solutions')
    .select('*, projects(id, name), problems(id, title)')
    .eq('organization_id', auth.user.organizationId)
    .order('created_at', { ascending: false });
  let repQuery = auth.supabase
    .from('reports')
    .select('*, projects(id, name)')
    .eq('organization_id', auth.user.organizationId)
    .order('event_date', { ascending: false });
  let chunkQuery = auth.supabase
    .from('knowledge_chunks')
    .select('*, projects(id, name), documents(id, title)')
    .eq('organization_id', auth.user.organizationId)
    .order('created_at', { ascending: false });
  let relQuery = auth.supabase
    .from('knowledge_relationships')
    .select('*')
    .eq('organization_id', auth.user.organizationId)
    .order('created_at', { ascending: false });

  if (hasProjectFilter && projectId) {
    decQuery = decQuery.eq('project_id', projectId);
    probQuery = probQuery.eq('project_id', projectId);
    solQuery = solQuery.eq('project_id', projectId);
    repQuery = repQuery.eq('project_id', projectId);
    chunkQuery = chunkQuery.eq('project_id', projectId);
    relQuery = relQuery.eq('project_id', projectId);
  }

  const [decisionsRes, problemsRes, solutionsRes, reportsRes, chunksRes, relsRes] =
    await Promise.all([decQuery, probQuery, solQuery, repQuery, chunkQuery, relQuery]);

  return NextResponse.json({
    decisions: decisionsRes.data ?? [],
    problems: problemsRes.data ?? [],
    solutions: solutionsRes.data ?? [],
    reports: reportsRes.data ?? [],
    chunks: chunksRes.data ?? [],
    relationships: relsRes.data ?? [],
  });
}
