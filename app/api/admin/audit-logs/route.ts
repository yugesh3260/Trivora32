import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isSupabaseServerConfigured } from '@/lib/demo/session';
import { getDemoStore } from '@/lib/demo/server-store';

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { roles: ['ADMIN'] });
  if (!auth.ok) return auth.response;

  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ logs: getDemoStore().auditLogs });
  }

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('audit_logs')
    .select('id, actor_id, actor_email, actor_role, action, resource_type, resource_id, project_id, metadata, created_at')
    .eq('organization_id', auth.user.organizationId)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ logs: data ?? [] });
}
