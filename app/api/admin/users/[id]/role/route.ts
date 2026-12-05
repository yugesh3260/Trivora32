import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth, writeAuditLog } from '@/lib/auth/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

const assignRoleSchema = z.object({
  role: z.enum(['ADMIN', 'MANAGER', 'EMPLOYEE']),
});

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  const auth = await requireApiAuth(request, { roles: ['ADMIN'] });
  if (!auth.ok) return auth.response;

  const targetUserId = params.id;
  const body = await request.json().catch(() => null);
  const parsed = assignRoleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid role value.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  if (targetUserId === auth.user.id && parsed.data.role !== 'ADMIN') {
    return NextResponse.json(
      { error: 'Administrators cannot remove their own ADMIN role.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const { data: existing, error: findErr } = await admin
    .from('organization_members')
    .select('id, role, profiles!user_id(email)')
    .eq('user_id', targetUserId)
    .eq('organization_id', auth.user.organizationId)
    .maybeSingle();

  if (findErr || !existing) {
    return NextResponse.json(
      { error: 'Target user membership not found.' },
      { status: 404 }
    );
  }

  const targetEmail = (existing.profiles as { email?: string } | null)?.email ?? '';
  if (
    auth.user.isDemo &&
    [
      'demo.admin@trivora-demo.local',
      'demo.manager@trivora-demo.local',
      'demo.employee@trivora-demo.local',
    ].includes(targetEmail)
  ) {
    return NextResponse.json(
      {
        error: 'Changing the role of core seeded Demo Mode accounts is disabled.',
        code: 'DEMO_MODE_RESTRICTED',
      },
      { status: 403 }
    );
  }

  const { error: updateErr } = await admin
    .from('organization_members')
    .update({
      role: parsed.data.role,
      assigned_by: auth.user.id,
    })
    .eq('id', existing.id);

  if (updateErr) {
    return NextResponse.json({ error: updateErr.message }, { status: 400 });
  }

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: 'role.assign',
    resourceType: 'organization_member',
    resourceId: targetUserId,
    metadata: {
      previousRole: existing.role,
      newRole: parsed.data.role,
    },
  });

  return NextResponse.json({
    ok: true,
    userId: targetUserId,
    role: parsed.data.role,
  });
}
