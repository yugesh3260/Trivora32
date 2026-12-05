import { NextResponse } from 'next/server';
import { getAuthenticatedContext, writeAuditLog } from '@/lib/auth/server';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import {
  DEMO_SESSION_COOKIE,
  isSupabaseServerConfigured,
} from '@/lib/demo/session';

export async function POST(request: Request) {
  const ctx = await getAuthenticatedContext(request);

  if (ctx.status === 'ok') {
    await writeAuditLog({
      organizationId: ctx.user.organizationId,
      actorId: ctx.user.id,
      actorEmail: ctx.user.email,
      actorRole: ctx.user.role,
      action: 'auth.logout',
      resourceType: 'session',
      resourceId: ctx.user.id,
    });
  }

  if (isSupabaseServerConfigured()) {
    try {
      const supabase = createSupabaseServerClient();
      await supabase.auth.signOut();
    } catch {
      // Ignore teardown errors
    }
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(DEMO_SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });

  return response;
}
