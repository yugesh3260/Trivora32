import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth, writeAuditLog } from '@/lib/auth/server';
import { isSupabaseServerConfigured } from '@/lib/demo/session';
import { getDemoAlertsForUser } from '@/lib/demo/server-store';

const createAlertSchema = z.object({
  projectId: z.string().uuid(),
  currentIssue: z.string().trim().min(5).max(500),
  historicalSolution: z.string().trim().min(5).max(1000),
  historicalSource: z.string().trim().min(2).max(200),
  historicalDate: z.string().optional(),
  similarity: z.number().int().min(0).max(100).default(85),
  rationale: z.string().trim().min(5).max(1500),
  recommendation: z.string().trim().min(5).max(1500),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ alerts: getDemoAlertsForUser(auth.user) });
  }

  const { data, error } = await auth.supabase
    .from('discovery_alerts')
    .select('*, projects(id, name)')
    .eq('organization_id', auth.user.organizationId)
    .order('similarity', { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ alerts: data ?? [] });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = createAlertSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid discovery alert payload.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const auth = await requireApiAuth(request, { projectId: parsed.data.projectId });
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.supabase
    .from('discovery_alerts')
    .insert({
      organization_id: auth.user.organizationId,
      project_id: parsed.data.projectId,
      current_issue: parsed.data.currentIssue,
      historical_solution: parsed.data.historicalSolution,
      historical_source: parsed.data.historicalSource,
      historical_date: parsed.data.historicalDate || new Date().toISOString().slice(0, 10),
      similarity: parsed.data.similarity,
      rationale: parsed.data.rationale,
      recommendation: parsed.data.recommendation,
      created_by: auth.user.id,
    })
    .select('*, projects(id, name)')
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: 'discovery_alert.create',
    resourceType: 'discovery_alert',
    resourceId: data.id,
    projectId: parsed.data.projectId,
  });

  return NextResponse.json({ alert: data }, { status: 201 });
}
