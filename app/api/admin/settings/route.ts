import { NextResponse } from 'next/server';
import { z } from 'zod';
import { blockDemoDestructiveAction, requireApiAuth, writeAuditLog } from '@/lib/auth/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

const orgSettingsSchema = z.object({
  orgName: z.string().trim().min(2).max(120),
  forgottenAlertsDefault: z.boolean().optional(),
  weeklyDigestDefault: z.boolean().optional(),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.supabase
    .from('organization_settings')
    .select('organization_id, org_name, forgotten_alerts_default, weekly_digest_default, updated_at')
    .eq('organization_id', auth.user.organizationId)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ settings: data });
}

export async function PATCH(request: Request) {
  const auth = await requireApiAuth(request, { roles: ['ADMIN'] });
  if (!auth.ok) return auth.response;

  const demoBlocked = blockDemoDestructiveAction(
    auth.user,
    'Changing organization-wide settings'
  );
  if (demoBlocked) return demoBlocked;

  const body = await request.json().catch(() => null);
  const parsed = orgSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid organization settings payload.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const updatePayload: Record<string, unknown> = {
    organization_id: auth.user.organizationId,
    org_name: parsed.data.orgName,
    updated_by: auth.user.id,
  };
  if (typeof parsed.data.forgottenAlertsDefault === 'boolean') {
    updatePayload.forgotten_alerts_default = parsed.data.forgottenAlertsDefault;
  }
  if (typeof parsed.data.weeklyDigestDefault === 'boolean') {
    updatePayload.weekly_digest_default = parsed.data.weeklyDigestDefault;
  }

  const { data, error } = await admin
    .from('organization_settings')
    .upsert(updatePayload, { onConflict: 'organization_id' })
    .select('organization_id, org_name, forgotten_alerts_default, weekly_digest_default, updated_at')
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await admin
    .from('organizations')
    .update({ name: parsed.data.orgName })
    .eq('id', auth.user.organizationId);

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: 'org_settings.update',
    resourceType: 'organization_settings',
    resourceId: auth.user.organizationId,
    metadata: parsed.data,
  });

  return NextResponse.json({ settings: data });
}
