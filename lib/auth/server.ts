import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createSupabaseServerClient,
  createSupabaseTokenClient,
} from '@/lib/supabase/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { AppRole, AuthContextUser } from '@/lib/auth/rbac';
import {
  DEMO_SESSION_COOKIE,
  isSupabaseFullServerConfigured,
  isSupabaseServerConfigured,
  verifyDemoSessionToken,
} from '@/lib/demo/session';
import { getDemoUserByRole, recordDemoAuditLog } from '@/lib/demo/server-store';

export type AuthLookupResult =
  | { status: 'ok'; user: AuthContextUser; supabase: SupabaseClient }
  | { status: 'unauthenticated'; reason: string }
  | { status: 'inactive'; reason: string }
  | { status: 'no_membership'; reason: string }
  | { status: 'misconfigured'; reason: string };

function extractBearerToken(request?: Request): string | null {
  if (!request) return null;
  const header = request.headers.get('authorization');
  if (!header) return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function extractCookieFromRequest(request: Request | undefined, name: string): string | null {
  try {
    const val = cookies().get(name)?.value;
    if (val) return val;
  } catch {
    // Fallback to raw Cookie header when outside Next request async storage
  }
  if (!request) return null;
  const cookieHeader = request.headers.get('cookie') || '';
  for (const part of cookieHeader.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

/**
 * Authoritative server-side identity & RBAC loader.
 * - When Supabase is configured: verifies user via supabase.auth.getUser() and resolves
 *   authoritative role from `organization_members` + `profiles.is_active`.
 * - When Supabase is NOT configured: verifies HMAC-signed HttpOnly Demo Session cookie.
 */
export async function getAuthenticatedContext(
  request?: Request
): Promise<AuthLookupResult> {
  if (!isSupabaseServerConfigured()) {
    const demoToken = extractCookieFromRequest(request, DEMO_SESSION_COOKIE);
    const payload = await verifyDemoSessionToken(demoToken);
    if (!payload) {
      return { status: 'unauthenticated', reason: 'Authentication required.' };
    }
    return {
      status: 'ok',
      supabase: null as unknown as SupabaseClient,
      user: getDemoUserByRole(payload.role),
    };
  }

  const bearerToken = extractBearerToken(request);
  const supabase = bearerToken
    ? createSupabaseTokenClient(bearerToken)
    : createSupabaseServerClient();

  const {
    data: { user: authUser },
    error: authError,
  } = bearerToken
    ? await supabase.auth.getUser(bearerToken)
    : await supabase.auth.getUser();

  if (authError || !authUser) {
    return { status: 'unauthenticated', reason: 'Authentication required.' };
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, email, full_name, department, is_active')
    .eq('id', authUser.id)
    .maybeSingle();

  if (profileError || !profile) {
    return {
      status: 'no_membership',
      reason: 'User profile is not provisioned in this organization.',
    };
  }

  if (!profile.is_active) {
    return {
      status: 'inactive',
      reason: 'Your account has been deactivated by an administrator.',
    };
  }

  const { data: membership, error: membershipError } = await supabase
    .from('organization_members')
    .select('organization_id, role, is_active, organizations(name, is_demo)')
    .eq('user_id', authUser.id)
    .maybeSingle();

  if (membershipError || !membership) {
    return {
      status: 'no_membership',
      reason: 'No organization membership found for this account.',
    };
  }

  if (!membership.is_active) {
    return {
      status: 'inactive',
      reason: 'Your organization membership is inactive.',
    };
  }

  const { data: projectRows } = await supabase
    .from('project_members')
    .select('project_id')
    .eq('user_id', authUser.id);

  const orgRelation = membership.organizations as
    | { name?: string; is_demo?: boolean }
    | { name?: string; is_demo?: boolean }[]
    | null;
  const orgObj = Array.isArray(orgRelation) ? orgRelation[0] : orgRelation;
  const organizationName = orgObj?.name ?? 'TRIVORA — Project Echo';
  const isDemo = Boolean(orgObj?.is_demo);

  return {
    status: 'ok',
    supabase,
    user: {
      id: profile.id,
      email: profile.email,
      fullName: profile.full_name,
      department: profile.department ?? '',
      isActive: profile.is_active,
      organizationId: membership.organization_id,
      organizationName,
      isDemo,
      role: membership.role as AppRole,
      projectIds: (projectRows ?? []).map((r) => r.project_id),
    },
  };
}

export async function requireApiAuth(
  request: Request,
  options?: {
    roles?: AppRole[];
    projectId?: string;
  }
): Promise<
  | { ok: true; user: AuthContextUser; supabase: SupabaseClient }
  | { ok: false; response: NextResponse }
> {
  const ctx = await getAuthenticatedContext(request);

  if (ctx.status === 'misconfigured') {
    return {
      ok: false,
      response: NextResponse.json(
        { error: ctx.reason, code: 'SERVER_MISCONFIGURED' },
        { status: 503 }
      ),
    };
  }

  if (ctx.status === 'unauthenticated') {
    return {
      ok: false,
      response: NextResponse.json(
        { error: ctx.reason, code: 'UNAUTHORIZED' },
        { status: 401 }
      ),
    };
  }

  if (ctx.status === 'inactive' || ctx.status === 'no_membership') {
    return {
      ok: false,
      response: NextResponse.json(
        { error: ctx.reason, code: 'FORBIDDEN' },
        { status: 403 }
      ),
    };
  }

  if (options?.roles && !options.roles.includes(ctx.user.role)) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: `Forbidden: requires one of [${options.roles.join(', ')}].`,
          code: 'INSUFFICIENT_ROLE',
        },
        { status: 403 }
      ),
    };
  }

  if (
    options?.projectId &&
    ctx.user.role !== 'ADMIN' &&
    !ctx.user.projectIds.includes(options.projectId)
  ) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: 'Forbidden: you are not assigned to this project.',
          code: 'PROJECT_ACCESS_DENIED',
        },
        { status: 403 }
      ),
    };
  }

  return { ok: true, user: ctx.user, supabase: ctx.supabase };
}

export function blockDemoDestructiveAction(
  user: AuthContextUser,
  actionDescription: string
): NextResponse | null {
  if (!user.isDemo) return null;
  return NextResponse.json(
    {
      error: `${actionDescription} is restricted in Demo Mode.`,
      code: 'DEMO_MODE_RESTRICTED',
    },
    { status: 403 }
  );
}

export async function writeAuditLog(params: {
  organizationId: string;
  actorId: string | null;
  actorEmail: string | null;
  actorRole: AppRole | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  projectId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  if (!isSupabaseFullServerConfigured()) {
    recordDemoAuditLog({
      actor_id: params.actorId,
      actor_email: params.actorEmail,
      actor_role: params.actorRole,
      action: params.action,
      resource_type: params.resourceType,
      resource_id: params.resourceId ?? null,
      project_id: params.projectId ?? null,
      metadata: params.metadata ?? {},
    });
    return;
  }

  try {
    const admin = createSupabaseAdminClient();
    await admin.from('audit_logs').insert({
      organization_id: params.organizationId,
      actor_id: params.actorId,
      actor_email: params.actorEmail,
      actor_role: params.actorRole,
      action: params.action,
      resource_type: params.resourceType,
      resource_id: params.resourceId ?? null,
      project_id: params.projectId ?? null,
      metadata: params.metadata ?? {},
    });
  } catch (err) {
    console.error('[audit_logs] Failed to record audit log:', err);
  }
}
