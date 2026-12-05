import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/server';
import { isSupabaseServerConfigured } from '@/lib/demo/session';
import { getDemoTimelineForUser } from '@/lib/demo/server-store';

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const projectId = searchParams.get('projectId');

  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({
      events: getDemoTimelineForUser(auth.user, projectId),
    });
  }
  const hasProjectFilter = Boolean(projectId && projectId !== 'ALL');

  let decQuery = auth.supabase
    .from('decisions')
    .select('id, project_id, title, rationale, decision_date, participants, status, projects(id, name)')
    .eq('organization_id', auth.user.organizationId);
  let repQuery = auth.supabase
    .from('reports')
    .select('id, project_id, report_type, title, summary, body, event_date, participants, projects(id, name)')
    .eq('organization_id', auth.user.organizationId);
  let probQuery = auth.supabase
    .from('problems')
    .select('id, project_id, title, description, reported_date, severity, status, projects(id, name)')
    .eq('organization_id', auth.user.organizationId);
  let solQuery = auth.supabase
    .from('solutions')
    .select('id, project_id, title, description, verified, created_at, projects(id, name)')
    .eq('organization_id', auth.user.organizationId);
  let entityQuery = auth.supabase
    .from('extracted_entities')
    .select('id, project_id, entity_type, name, detail, occurred_on, created_at, projects(id, name)')
    .eq('organization_id', auth.user.organizationId)
    .in('entity_type', ['event', 'technical_discussion']);

  if (hasProjectFilter && projectId) {
    decQuery = decQuery.eq('project_id', projectId);
    repQuery = repQuery.eq('project_id', projectId);
    probQuery = probQuery.eq('project_id', projectId);
    solQuery = solQuery.eq('project_id', projectId);
    entityQuery = entityQuery.eq('project_id', projectId);
  }

  const [decisionsRes, reportsRes, problemsRes, solutionsRes, entitiesRes] =
    await Promise.all([decQuery, repQuery, probQuery, solQuery, entityQuery]);

  const events = [
    ...(decisionsRes.data ?? []).map((d) => ({
      id: `dec-${d.id}`,
      date: d.decision_date,
      title: d.title,
      description: d.rationale,
      projectId: d.project_id,
      project: (d.projects as { name?: string } | null)?.name ?? 'Project',
      kind: 'decision' as const,
      participants: d.participants ?? [],
    })),
    ...(reportsRes.data ?? []).map((r) => ({
      id: `rep-${r.id}`,
      date: r.event_date,
      title: r.title,
      description: r.summary || r.body,
      projectId: r.project_id,
      project: (r.projects as { name?: string } | null)?.name ?? 'Project',
      kind:
        r.report_type === 'meeting_transcript'
          ? ('discussion' as const)
          : r.report_type === 'project_update'
            ? ('update' as const)
            : ('milestone' as const),
      participants: r.participants ?? [],
    })),
    ...(solutionsRes.data ?? []).map((s) => ({
      id: `sol-${s.id}`,
      date: String(s.created_at).slice(0, 10),
      title: s.title,
      description: s.description,
      projectId: s.project_id,
      project: (s.projects as { name?: string } | null)?.name ?? 'Project',
      kind: 'solution' as const,
      participants: [s.verified ? 'Verified Solution' : 'Proposed Solution'],
    })),
    ...(problemsRes.data ?? []).map((p) => ({
      id: `prob-${p.id}`,
      date: p.reported_date,
      title: p.title,
      description: p.description,
      projectId: p.project_id,
      project: (p.projects as { name?: string } | null)?.name ?? 'Project',
      kind: 'incident' as const,
      participants: [p.severity.toUpperCase()],
    })),
    ...(entitiesRes.data ?? []).map((e) => ({
      id: `ent-${e.id}`,
      date: e.occurred_on || String(e.created_at).slice(0, 10),
      title: e.name,
      description: e.detail || 'Extracted from uploaded document.',
      projectId: e.project_id,
      project: (e.projects as { name?: string } | null)?.name ?? 'Project',
      kind: e.entity_type === 'technical_discussion' ? ('discussion' as const) : ('event' as const),
      participants: [],
    })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  return NextResponse.json({ events });
}
