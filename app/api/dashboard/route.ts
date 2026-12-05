import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/server';
import { isSupabaseServerConfigured } from '@/lib/demo/session';
import { getDemoDashboardForUser } from '@/lib/demo/server-store';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(getDemoDashboardForUser(auth.user));
  }

  const orgId = auth.user.organizationId;

  const [docsRes, chunksRes, projectsRes, decisionsRes, alertsRes, submissionsRes] =
    await Promise.all([
      auth.supabase
        .from('documents')
        .select('id, title, category, created_at, processing_status, projects(name), author:profiles!documents_author_id_fkey(full_name)')
        .eq('organization_id', orgId)
        .order('created_at', { ascending: false }),
      auth.supabase
        .from('knowledge_chunks')
        .select('id, created_at')
        .eq('organization_id', orgId),
      auth.supabase
        .from('projects')
        .select('id, status')
        .eq('organization_id', orgId)
        .eq('status', 'active'),
      auth.supabase
        .from('decisions')
        .select('id')
        .eq('organization_id', orgId),
      auth.supabase
        .from('discovery_alerts')
        .select('id, current_issue, historical_source, recommendation, similarity, status, projects(name)')
        .eq('organization_id', orgId)
        .order('similarity', { ascending: false })
        .limit(5),
      auth.supabase
        .from('submissions')
        .select('id, type, title, status, updated_at, projects(name)')
        .eq('organization_id', orgId)
        .order('updated_at', { ascending: false })
        .limit(6),
    ]);

  const docs = docsRes.data ?? [];
  const chunks = chunksRes.data ?? [];
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const growthSeries: { month: string; documents: number; records: number }[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const endOfMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59);
    growthSeries.push({
      month: MONTH_NAMES[d.getMonth()],
      documents: docs.filter((x) => new Date(x.created_at) <= endOfMonth).length,
      records: chunks.filter((x) => new Date(x.created_at) <= endOfMonth).length,
    });
  }

  return NextResponse.json({
    stats: {
      totalDocuments: docs.length,
      documentsThisWeek: docs.filter((d) => new Date(d.created_at) >= weekAgo).length,
      knowledgeRecords: chunks.length,
      activeProjects: (projectsRes.data ?? []).length,
      decisionsStored: (decisionsRes.data ?? []).length,
      forgottenDiscoveries: (alertsRes.data ?? []).filter((a) => a.status === 'new').length,
    },
    growthSeries,
    recentDocuments: docs.slice(0, 5),
    recentActivity: (submissionsRes.data ?? []).map((s) => ({
      id: s.id,
      kind: s.type === 'document' ? 'indexing' : 'query',
      title: `${s.title} (${s.status})`,
      detail: `${(s.projects as { name?: string } | null)?.name ?? 'Project'} · ${s.type}`,
      at: s.updated_at,
    })),
    recommendations: (alertsRes.data ?? []).slice(0, 3),
  });
}
