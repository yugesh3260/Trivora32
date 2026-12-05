import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isSupabaseServerConfigured } from '@/lib/demo/session';
import { getDemoDirectory } from '@/lib/demo/server-store';

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { roles: ['ADMIN', 'MANAGER'] });
  if (!auth.ok) return auth.response;

  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ members: getDemoDirectory() });
  }

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('organization_members')
    .select(
      `
      user_id,
      role,
      is_active,
      profiles!user_id (
        id,
        email,
        full_name,
        department,
        is_active
      )
    `
    )
    .eq('organization_id', auth.user.organizationId)
    .eq('is_active', true);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const members = (data ?? [])
    .map((m) => {
      const p = m.profiles as unknown as {
        id: string;
        email: string;
        full_name: string;
        department: string;
        is_active: boolean;
      };
      if (!p?.is_active) return null;
      return {
        id: p.id,
        email: p.email,
        fullName: p.full_name,
        department: p.department,
        role: m.role,
      };
    })
    .filter(Boolean);

  return NextResponse.json({ members });
}
