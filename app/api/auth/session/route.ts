import { NextResponse } from 'next/server';
import { getAuthenticatedContext } from '@/lib/auth/server';

export async function GET(request: Request) {
  const ctx = await getAuthenticatedContext(request);

  if (ctx.status === 'misconfigured') {
    return NextResponse.json(
      { error: ctx.reason, code: 'SERVER_MISCONFIGURED' },
      { status: 503 }
    );
  }

  if (ctx.status === 'unauthenticated') {
    return NextResponse.json(
      { error: ctx.reason, code: 'UNAUTHORIZED' },
      { status: 401 }
    );
  }

  if (ctx.status === 'inactive' || ctx.status === 'no_membership') {
    return NextResponse.json(
      { error: ctx.reason, code: 'FORBIDDEN' },
      { status: 403 }
    );
  }

  return NextResponse.json({ user: ctx.user });
}
