import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { writeAuditLog } from '@/lib/auth/server';
import type { AppRole } from '@/lib/auth/rbac';
import {
  DEMO_SESSION_COOKIE,
  isSupabaseFullServerConfigured,
  isSupabaseServerConfigured,
  signDemoSessionToken,
} from '@/lib/demo/session';
import { getDemoUserByRole } from '@/lib/demo/server-store';

const demoLoginSchema = z.object({
  role: z.enum(['ADMIN', 'MANAGER', 'EMPLOYEE']),
});

const DEMO_ACCOUNT_BY_ROLE: Record<AppRole, string> = {
  ADMIN: 'demo.admin@trivora-demo.local',
  MANAGER: 'demo.manager@trivora-demo.local',
  EMPLOYEE: 'demo.employee@trivora-demo.local',
};

const ROLE_LANDING_PATH: Record<AppRole, string> = {
  ADMIN: '/',
  MANAGER: '/',
  EMPLOYEE: '/',
};

export async function POST(request: Request) {
  if (process.env.DEMO_MODE_ENABLED === 'false') {
    return NextResponse.json(
      { error: 'Demo Mode is disabled in this environment.' },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = demoLoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid demo role selection.' },
      { status: 400 }
    );
  }

  const requestedRole = parsed.data.role;

  // Mode A: Supabase is NOT configured -> issue HMAC-signed HttpOnly Demo Session cookie
  if (!isSupabaseServerConfigured()) {
    const demoUser = getDemoUserByRole(requestedRole);
    const signedToken = await signDemoSessionToken({
      userId: demoUser.id,
      role: requestedRole,
    });

    await writeAuditLog({
      organizationId: demoUser.organizationId,
      actorId: demoUser.id,
      actorEmail: demoUser.email,
      actorRole: requestedRole,
      action: 'auth.demo_login',
      resourceType: 'session',
      resourceId: demoUser.id,
      metadata: { isDemo: true, mode: 'local_demo', role: requestedRole },
    });

    const response = NextResponse.json({
      ok: true,
      role: requestedRole,
      organizationName: demoUser.organizationName,
      isDemo: true,
      mode: 'local_demo',
      redirectTo: ROLE_LANDING_PATH[requestedRole],
    });

    response.cookies.set(DEMO_SESSION_COOKIE, signedToken, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 8,
    });

    return response;
  }

  // Mode B: Supabase IS configured -> keep real Supabase Authentication strictly enforced
  if (!isSupabaseFullServerConfigured()) {
    return NextResponse.json(
      {
        error:
          'SUPABASE_SERVICE_ROLE_KEY is missing in .env.local for server-side Supabase Demo Access.',
        code: 'SERVER_MISCONFIGURED',
      },
      { status: 503 }
    );
  }

  const expectedEmail = DEMO_ACCOUNT_BY_ROLE[requestedRole];
  const admin = createSupabaseAdminClient();

  const { data: demoOrg, error: orgErr } = await admin
    .from('organizations')
    .select('id, name, is_demo')
    .eq('slug', 'trivora-echo-demo')
    .eq('is_demo', true)
    .maybeSingle();

  if (orgErr || !demoOrg) {
    return NextResponse.json(
      {
        error:
          'Demo workspace is not provisioned yet. Run migration 005_demo_mode_isolation.sql and node scripts/seed-demo-org.mjs.',
        code: 'DEMO_NOT_PROVISIONED',
      },
      { status: 404 }
    );
  }

  const { data: profile } = await admin
    .from('profiles')
    .select('id, email, is_active')
    .eq('email', expectedEmail)
    .maybeSingle();

  if (!profile || !profile.is_active) {
    return NextResponse.json(
      {
        error: `Demo ${requestedRole} account is not seeded yet. Run node scripts/seed-demo-org.mjs.`,
        code: 'DEMO_ACCOUNT_MISSING',
      },
      { status: 404 }
    );
  }

  const { data: membership } = await admin
    .from('organization_members')
    .select('role, is_active')
    .eq('organization_id', demoOrg.id)
    .eq('user_id', profile.id)
    .maybeSingle();

  if (!membership || !membership.is_active || membership.role !== requestedRole) {
    return NextResponse.json(
      {
        error: `Demo account role mismatch for ${requestedRole}. Re-run node scripts/seed-demo-org.mjs.`,
        code: 'DEMO_ROLE_MISMATCH',
      },
      { status: 403 }
    );
  }

  const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email: expectedEmail,
  });

  const hashedToken = linkData?.properties?.hashed_token;
  if (linkErr || !hashedToken) {
    return NextResponse.json(
      { error: linkErr?.message || 'Unable to generate demo auth session.' },
      { status: 500 }
    );
  }

  const supabase = createSupabaseServerClient();
  const { data: verified, error: verifyErr } = await supabase.auth.verifyOtp({
    token_hash: hashedToken,
    type: 'magiclink',
  });

  if (verifyErr || !verified.session) {
    return NextResponse.json(
      { error: verifyErr?.message || 'Unable to establish Supabase session.' },
      { status: 401 }
    );
  }

  await writeAuditLog({
    organizationId: demoOrg.id,
    actorId: profile.id,
    actorEmail: expectedEmail,
    actorRole: requestedRole,
    action: 'auth.demo_login',
    resourceType: 'session',
    resourceId: profile.id,
    metadata: { isDemo: true, role: requestedRole },
  });

  return NextResponse.json({
    ok: true,
    role: requestedRole,
    organizationName: demoOrg.name,
    isDemo: true,
    redirectTo: ROLE_LANDING_PATH[requestedRole],
  });
}
