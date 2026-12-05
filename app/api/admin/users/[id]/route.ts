import { NextResponse } from 'next/server';
import { z } from 'zod';
import { blockDemoDestructiveAction, requireApiAuth, writeAuditLog } from '@/lib/auth/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  department: z.string().trim().max(80).optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  const auth = await requireApiAuth(request, { roles: ['ADMIN'] });
  if (!auth.ok) return auth.response;

  const targetUserId = params.id;
  const body = await request.json().catch(() => null);
  const parsed = updateUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid user update payload.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  if (targetUserId === auth.user.id && parsed.data.isActive === false) {
    return NextResponse.json(
      { error: 'Administrators cannot deactivate their own account.' },
      { status: 400 }
    );
  }

  if (parsed.data.isActive === false) {
    const demoBlocked = blockDemoDestructiveAction(
      auth.user,
      'Deactivating user accounts'
    );
    if (demoBlocked) return demoBlocked;
  }

  const admin = createSupabaseAdminClient();

  const { data: membership } = await admin
    .from('organization_members')
    .select('id, organization_id')
    .eq('user_id', targetUserId)
    .eq('organization_id', auth.user.organizationId)
    .maybeSingle();

  if (!membership) {
    return NextResponse.json({ error: 'User not found in organization.' }, { status: 404 });
  }

  const profilePatch: Record<string, unknown> = {};
  if (parsed.data.fullName !== undefined) profilePatch.full_name = parsed.data.fullName;
  if (parsed.data.department !== undefined) profilePatch.department = parsed.data.department;
  if (parsed.data.isActive !== undefined) profilePatch.is_active = parsed.data.isActive;

  if (Object.keys(profilePatch).length > 0) {
    const { error: pErr } = await admin
      .from('profiles')
      .update(profilePatch)
      .eq('id', targetUserId);
    if (pErr) {
      return NextResponse.json({ error: pErr.message }, { status: 400 });
    }
  }

  if (parsed.data.isActive !== undefined) {
    const { error: mErr } = await admin
      .from('organization_members')
      .update({ is_active: parsed.data.isActive })
      .eq('user_id', targetUserId)
      .eq('organization_id', auth.user.organizationId);
    if (mErr) {
      return NextResponse.json({ error: mErr.message }, { status: 400 });
    }
  }

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action:
      parsed.data.isActive === false
        ? 'user.deactivate'
        : parsed.data.isActive === true
          ? 'user.reactivate'
          : 'user.update',
    resourceType: 'user',
    resourceId: targetUserId,
    metadata: parsed.data,
  });

  return NextResponse.json({ ok: true });
}
