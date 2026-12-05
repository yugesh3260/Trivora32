import { NextResponse } from 'next/server';
import { requireApiAuth } from '@/lib/auth/server';
import { isSupabaseServerConfigured } from '@/lib/demo/session';
import { getDemoStore } from '@/lib/demo/server-store';

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (!isSupabaseServerConfigured()) {
    const convs = Object.values(getDemoStore().conversations).map((c) => ({
      id: c.id,
      title: c.title,
      created_at: c.updated_at,
      updated_at: c.updated_at,
    }));
    return NextResponse.json({ conversations: convs });
  }

  const { data, error } = await auth.supabase
    .from('ai_conversations')
    .select('id, title, created_at, updated_at')
    .eq('organization_id', auth.user.organizationId)
    .eq('user_id', auth.user.id)
    .order('updated_at', { ascending: false })
    .limit(30);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ conversations: data ?? [] });
}
