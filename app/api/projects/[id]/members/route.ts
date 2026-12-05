import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth, writeAuditLog } from '@/lib/auth/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

const assignMemberSchema = z.object({
  userId: z.string().uuid(),
  teamRole: z.enum(['lead', 'member']).default('member'),
});

const removeMemberSchema = z.object({
  userId: z.string().uuid(),
});

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  const projectId = params.id;
  const auth = await requireApiAuth(request, {
    roles: ['ADMIN', 'MANAGER'],
    projectId,
  });
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = assignMemberSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid member assignment payload.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();

  // Verify project belongs to the caller's organization
  const { data: project } = await admin
    .from('projects')
    .select('id, organization_id')
    .eq('id', projectId)
    .eq('organization_id', auth.user.organizationId)
    .maybeSingle();

  if (!project) {
    return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  }

  // Verify target user belongs to the same organization and is active
  const { data: targetMembership } = await admin
    .from('organization_members')
    .select('user_id, role, is_active')
    .eq('user_id', parsed.data.userId)
    .eq('organization_id', auth.user.organizationId)
    .maybeSingle();

  if (!targetMembership || !targetMembership.is_active) {
    return NextResponse.json(
      { error: 'Target user is not an active member of this organization.' },
      { status: 404 }
    );
  }

  // Managers cannot alter ADMIN assignments
  if (auth.user.role === 'MANAGER' && targetMembership.role === 'ADMIN') {
    return NextResponse.json(
      { error: 'Managers cannot modify administrator project assignments.' },
      { status: 403 }
    );
  }

  const { data, error } = await auth.supabase
    .from('project_members')
    .upsert(
      {
        project_id: projectId,
        user_id: parsed.data.userId,
        team_role: parsed.data.teamRole,
        assigned_by: auth.user.id,
      },
      { onConflict: 'project_id,user_id' }
    )
    .select('id, project_id, user_id, team_role, created_at')
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: 'project_member.assign',
    resourceType: 'project_member',
    resourceId: parsed.data.userId,
    projectId,
    metadata: { teamRole: parsed.data.teamRole },
  });

  return NextResponse.json({ member: data }, { status: 201 });
}

export async function DELETE(
  request: Request,
  { params }: { params: { id: string } }
) {
  const projectId = params.id;
  const auth = await requireApiAuth(request, {
    roles: ['ADMIN', 'MANAGER'],
    projectId,
  });
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = removeMemberSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid userId payload.' },
      { status: 400 }
    );
  }

  if (auth.user.role === 'MANAGER' && parsed.data.userId === auth.user.id) {
    return NextResponse.json(
      { error: 'Managers cannot remove themselves from an assigned project.' },
      { status: 400 }
    );
  }

  const { error } = await auth.supabase
    .from('project_members')
    .delete()
    .eq('project_id', projectId)
    .eq('user_id', parsed.data.userId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: 'project_member.remove',
    resourceType: 'project_member',
    resourceId: parsed.data.userId,
    projectId,
  });

  return NextResponse.json({ ok: true });
}
