import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/server';
import { isSupabaseServerConfigured } from '@/lib/demo/session';
import { getDemoInsightsForUser } from '@/lib/demo/server-store';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { roles: ['ADMIN', 'MANAGER'] });
  if (!auth.ok) return auth.response;

  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(getDemoInsightsForUser(auth.user));
  }

  const orgId = auth.user.organizationId;

  const [docsRes, chunksRes, decisionsRes, projectsRes, submissionsRes] =
    await Promise.all([
      auth.supabase
        .from('documents')
        .select('id, project_id, category, processing_status, created_at, projects(name)')
        .eq('organization_id', orgId),
      auth.supabase
        .from('knowledge_chunks')
        .select('id, project_id, created_at')
        .eq('organization_id', orgId),
      auth.supabase
        .from('decisions')
        .select('id, project_id, created_at')
        .eq('organization_id', orgId),
      auth.supabase
        .from('projects')
        .select('id, name')
        .eq('organization_id', orgId),
      auth.supabase
        .from('submissions')
        .select('id, project_id, status, projects(name)')
        .eq('organization_id', orgId),
    ]);

  const docs = docsRes.data ?? [];
  const chunks = chunksRes.data ?? [];
  const decisions = decisionsRes.data ?? [];
  const projects = projectsRes.data ?? [];
  const submissions = submissionsRes.data ?? [];

  const indexedCount = docs.filter((d) => d.processing_status === 'indexed').length;
  const indexingHealth = docs.length === 0 ? 100 : Math.round((indexedCount / docs.length) * 100);

  // Build 6-month cumulative/bucket growth series
  const now = new Date();
  const growthSeries: { month: string; documents: number; records: number }[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const endOfMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59);
    const docCount = docs.filter((x) => new Date(x.created_at) <= endOfMonth).length;
    const chunkCount = chunks.filter((x) => new Date(x.created_at) <= endOfMonth).length;
    growthSeries.push({
      month: MONTH_NAMES[d.getMonth()],
      documents: docCount,
      records: chunkCount,
    });
  }

  const catMap = new Map<string, number>();
  for (const d of docs) {
    catMap.set(d.category, (catMap.get(d.category) ?? 0) + 1);
  }
  const categoryBreakdown = Array.from(catMap.entries()).map(([category, count]) => ({
    category,
    count,
  }));

  const projMap = new Map<string, number>();
  for (const p of projects) projMap.set(p.name, 0);
  for (const s of submissions) {
    const pname = (s.projects as { name?: string } | null)?.name ?? 'Project';
    projMap.set(pname, (projMap.get(pname) ?? 0) + 1);
  }
  const projectActivity = Array.from(projMap.entries()).map(([project, contributions]) => ({
    project,
    contributions,
  }));

  return NextResponse.json({
    stats: {
      totalDocuments: docs.length,
      knowledgeRecords: chunks.length,
      indexingHealth,
      decisionsStored: decisions.length,
      totalSubmissions: submissions.length,
      approvedSubmissions: submissions.filter((s) => s.status === 'APPROVED').length,
      pendingSubmissions: submissions.filter((s) =>
        ['SUBMITTED', 'UNDER_REVIEW'].includes(s.status)
      ).length,
    },
    growthSeries,
    categoryBreakdown,
    projectActivity,
  });
}
