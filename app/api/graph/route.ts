import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/server';
import type { GraphNodeType } from '@/lib/demo-data';
import { isSupabaseServerConfigured } from '@/lib/demo/session';
import { getDemoGraph } from '@/lib/demo/server-store';

interface GraphNode {
  id: string;
  label: string;
  type: GraphNodeType;
  detail: string;
  meta?: string;
  projectId?: string;
}

interface GraphLink {
  id?: string;
  source: string;
  target: string;
  label?: string;
}

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (!isSupabaseServerConfigured()) {
    return NextResponse.json(getDemoGraph());
  }

  const orgId = auth.user.organizationId;

  const [
    projectsRes,
    membersRes,
    docsRes,
    decisionsRes,
    problemsRes,
    solutionsRes,
    eventsRes,
    relsRes,
  ] = await Promise.all([
    auth.supabase
      .from('projects')
      .select('id, name, description, status')
      .eq('organization_id', orgId),
    auth.supabase
      .from('project_members')
      .select('project_id, user_id, team_role, profiles!project_members_user_id_fkey(id, full_name, department, email)'),
    auth.supabase
      .from('documents')
      .select('id, project_id, author_id, title, category, summary')
      .eq('organization_id', orgId)
      .limit(35),
    auth.supabase
      .from('decisions')
      .select('id, project_id, author_id, title, rationale, status')
      .eq('organization_id', orgId)
      .limit(35),
    auth.supabase
      .from('problems')
      .select('id, project_id, author_id, title, description, severity, status')
      .eq('organization_id', orgId)
      .limit(35),
    auth.supabase
      .from('solutions')
      .select('id, project_id, problem_id, author_id, title, description, verified')
      .eq('organization_id', orgId)
      .limit(35),
    auth.supabase
      .from('extracted_entities')
      .select('id, project_id, document_id, report_id, name, detail, occurred_on')
      .eq('organization_id', orgId)
      .eq('entity_type', 'event')
      .limit(25),
    auth.supabase
      .from('knowledge_relationships')
      .select('*')
      .eq('organization_id', orgId)
      .limit(100),
  ]);

  const nodes: GraphNode[] = [];
  const links: GraphLink[] = [];
  const nodeIds = new Set<string>();
  const linkKeys = new Set<string>();

  const pushNode = (n: GraphNode) => {
    if (!nodeIds.has(n.id)) {
      nodeIds.add(n.id);
      nodes.push(n);
    }
  };

  const pushLink = (l: GraphLink) => {
    const key = `${l.source}->${l.target}:${l.label ?? ''}`;
    if (!linkKeys.has(key) && nodeIds.has(l.source) && nodeIds.has(l.target)) {
      linkKeys.add(key);
      links.push(l);
    }
  };

  for (const p of projectsRes.data ?? []) {
    pushNode({
      id: p.id,
      label: p.name,
      type: 'project',
      detail: p.description || 'Organization project.',
      meta: 'Project',
      projectId: p.id,
    });
  }

  for (const m of membersRes.data ?? []) {
    const prof = m.profiles as unknown as {
      id: string;
      full_name: string;
      department: string;
      email: string;
    } | null;
    if (!prof || !nodeIds.has(m.project_id)) continue;
    pushNode({
      id: prof.id,
      label: prof.full_name || prof.email,
      type: 'employee',
      detail: `${prof.department || 'Team Member'} (${prof.email})`,
      meta: m.team_role === 'lead' ? 'Project Lead' : 'Member',
      projectId: m.project_id,
    });
    pushLink({ source: prof.id, target: m.project_id, label: m.team_role });
  }

  for (const d of docsRes.data ?? []) {
    pushNode({
      id: d.id,
      label: d.title,
      type: 'document',
      detail: d.summary || 'Uploaded knowledge document.',
      meta: d.category,
      projectId: d.project_id,
    });
    pushLink({ source: d.project_id, target: d.id, label: 'contains' });
    if (d.author_id) pushLink({ source: d.author_id, target: d.id, label: 'authored' });
  }

  for (const dec of decisionsRes.data ?? []) {
    pushNode({
      id: dec.id,
      label: dec.title,
      type: 'decision',
      detail: dec.rationale,
      meta: dec.status,
      projectId: dec.project_id,
    });
    pushLink({ source: dec.project_id, target: dec.id, label: 'decided' });
    if (dec.author_id) pushLink({ source: dec.author_id, target: dec.id, label: 'proposed' });
  }

  for (const prob of problemsRes.data ?? []) {
    pushNode({
      id: prob.id,
      label: prob.title,
      type: 'problem',
      detail: prob.description,
      meta: `${prob.severity} · ${prob.status}`,
      projectId: prob.project_id,
    });
    pushLink({ source: prob.project_id, target: prob.id, label: 'reported' });
  }

  for (const sol of solutionsRes.data ?? []) {
    pushNode({
      id: sol.id,
      label: sol.title,
      type: 'solution',
      detail: sol.description,
      meta: sol.verified ? 'Verified' : 'Proposed',
      projectId: sol.project_id,
    });
    if (sol.problem_id) {
      pushLink({ source: sol.problem_id, target: sol.id, label: 'solved by' });
    } else {
      pushLink({ source: sol.project_id, target: sol.id, label: 'solution' });
    }
  }

  for (const ev of eventsRes.data ?? []) {
    pushNode({
      id: ev.id,
      label: ev.name,
      type: 'event',
      detail: ev.detail || 'Extracted organizational event.',
      meta: ev.occurred_on || 'Event',
      projectId: ev.project_id,
    });
    pushLink({ source: ev.project_id, target: ev.id, label: 'event' });
    if (ev.document_id) {
      pushLink({ source: ev.document_id, target: ev.id, label: 'mentions' });
    }
  }

  for (const rel of relsRes.data ?? []) {
    pushLink({
      id: rel.id,
      source: rel.source_id,
      target: rel.target_id,
      label: rel.relationship_type,
    });
  }

  return NextResponse.json({ nodes, links });
}
