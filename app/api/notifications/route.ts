import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/lib/auth/server';
import { isSupabaseServerConfigured } from '@/lib/demo/session';
import { getDemoStore } from '@/lib/demo/server-store';

const markReadSchema = z.object({
  id: z.string().uuid().optional(),
  markAll: z.boolean().optional(),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (!isSupabaseServerConfigured()) {
    const store = getDemoStore();
    const notifications = store.notifications.filter(
      (n) => auth.user.role === 'ADMIN' || auth.user.projectIds.includes(n.project_id)
    );
    return NextResponse.json({
      notifications,
      unreadCount: notifications.filter((n) => !n.is_read).length,
    });
  }

  const { data, error } = await auth.supabase
    .from('notifications')
    .select('id, project_id, alert_id, title, message, is_read, created_at')
    .eq('user_id', auth.user.id)
    .eq('organization_id', auth.user.organizationId)
    .order('created_at', { ascending: false })
    .limit(20);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const notifications = data ?? [];
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return NextResponse.json({ notifications, unreadCount });
}

export async function PATCH(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = markReadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid notification payload.' }, { status: 400 });
  }

  if (!isSupabaseServerConfigured()) {
    const store = getDemoStore();
    for (const n of store.notifications) {
      if (parsed.data.markAll || n.id === parsed.data.id) {
        n.is_read = true;
      }
    }
    return NextResponse.json({ ok: true });
  }

  let query = auth.supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', auth.user.id);

  if (!parsed.data.markAll && parsed.data.id) {
    query = query.eq('id', parsed.data.id);
  }

  const { error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}
