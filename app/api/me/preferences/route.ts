import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/lib/auth/server';
import { isSupabaseServerConfigured } from '@/lib/demo/session';
import { getDemoStore } from '@/lib/demo/server-store';

const updatePrefsSchema = z.object({
  forgottenAlertsEnabled: z.boolean().optional(),
  weeklyDigestEnabled: z.boolean().optional(),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (!isSupabaseServerConfigured()) {
    const store = getDemoStore();
    const prefs = store.prefsByUser[auth.user.id] ?? {
      forgotten_alerts_enabled: true,
      weekly_digest_enabled: false,
    };
    return NextResponse.json({
      preferences: prefs,
      organizationSettings: {
        org_name: `${auth.user.organizationName} [DEMO]`,
        forgotten_alerts_default: true,
        weekly_digest_default: false,
      },
    });
  }

  const [{ data: prefs }, { data: orgSettings }] = await Promise.all([
    auth.supabase
      .from('user_preferences')
      .select('forgotten_alerts_enabled, weekly_digest_enabled, updated_at')
      .eq('user_id', auth.user.id)
      .maybeSingle(),
    auth.supabase
      .from('organization_settings')
      .select('org_name, forgotten_alerts_default, weekly_digest_default, updated_at')
      .eq('organization_id', auth.user.organizationId)
      .maybeSingle(),
  ]);

  return NextResponse.json({
    preferences: prefs ?? {
      forgotten_alerts_enabled: true,
      weekly_digest_enabled: false,
    },
    organizationSettings: orgSettings ?? {
      org_name: auth.user.organizationName,
      forgotten_alerts_default: true,
      weekly_digest_default: false,
    },
  });
}

export async function PATCH(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = updatePrefsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid preferences payload.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  if (!isSupabaseServerConfigured()) {
    const store = getDemoStore();
    const current = store.prefsByUser[auth.user.id] ?? {
      forgotten_alerts_enabled: true,
      weekly_digest_enabled: false,
    };
    const updated = {
      forgotten_alerts_enabled:
        parsed.data.forgottenAlertsEnabled ?? current.forgotten_alerts_enabled,
      weekly_digest_enabled:
        parsed.data.weeklyDigestEnabled ?? current.weekly_digest_enabled,
    };
    store.prefsByUser[auth.user.id] = updated;
    return NextResponse.json({ preferences: updated });
  }

  const updatePayload: Record<string, unknown> = {
    user_id: auth.user.id,
  };
  if (typeof parsed.data.forgottenAlertsEnabled === 'boolean') {
    updatePayload.forgotten_alerts_enabled = parsed.data.forgottenAlertsEnabled;
  }
  if (typeof parsed.data.weeklyDigestEnabled === 'boolean') {
    updatePayload.weekly_digest_enabled = parsed.data.weeklyDigestEnabled;
  }

  const { data, error } = await auth.supabase
    .from('user_preferences')
    .upsert(updatePayload, { onConflict: 'user_id' })
    .select('forgotten_alerts_enabled, weekly_digest_enabled, updated_at')
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ preferences: data });
}
