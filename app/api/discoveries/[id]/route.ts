import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth, writeAuditLog } from '@/lib/auth/server';
import { isSupabaseServerConfigured } from '@/lib/demo/session';
import { updateDemoAlertStatus } from '@/lib/demo/server-store';

const patchAlertSchema = z.object({
  status: z.enum(['new', 'reviewed', 'dismissed']),
});

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = patchAlertSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid status payload.' }, { status: 400 });
  }

  if (!isSupabaseServerConfigured()) {
    const alert = updateDemoAlertStatus(params.id, parsed.data.status);
    if (!alert) {
      return NextResponse.json({ error: 'Alert not found.' }, { status: 404 });
    }
    return NextResponse.json({ alert });
  }

  const { data, error } = await auth.supabase
    .from('discovery_alerts')
    .update({
      status: parsed.data.status,
      reviewed_by: auth.user.id,
      reviewed_at: new Date().toISOString(),
    })
    .eq('id', params.id)
    .eq('organization_id', auth.user.organizationId)
    .select('*, projects(id, name)')
    .single();

  if (error || !data) {
    return NextResponse.json({ error: error?.message || 'Alert not found.' }, { status: 404 });
  }

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: `discovery_alert.${parsed.data.status}`,
    resourceType: 'discovery_alert',
    resourceId: params.id,
    projectId: data.project_id,
  });

  return NextResponse.json({ alert: data });
}
