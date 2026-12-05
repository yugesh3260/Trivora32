import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth, writeAuditLog } from '@/lib/auth/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isSupabaseServerConfigured } from '@/lib/demo/session';
import { getDemoDirectory } from '@/lib/demo/server-store';

const createUserSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
  fullName: z.string().trim().min(2).max(120),
  department: z.string().trim().max(80).optional().default(''),
  role: z.enum(['ADMIN', 'MANAGER', 'EMPLOYEE']),
  projectIds: z.array(z.string().uuid()).optional().default([]),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request, { roles: ['ADMIN'] });
  if (!auth.ok) return auth.response;

  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ users: getDemoDirectory() });
  }

  const admin = createSupabaseAdminClient();
  const { data: memberships, error } = await admin
    .from('organization_members')
    .select(
      `
      id,
      user_id,
      role,
      is_active,
      created_at,
      profiles!user_id (
        id,
        email,
        full_name,
        department,
        is_active,
        created_at
      )
    `
    )
    .eq('organization_id', auth.user.organizationId)
    .order('created_at', { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const { data: projectMembers } = await admin
    .from('project_members')
    .select('user_id, project_id, team_role, projects(id, name)');

  const projectsByUser = new Map<
    string,
    { projectId: string; projectName: string; teamRole: string }[]
  >();

  for (const pm of projectMembers ?? []) {
    const proj = pm.projects as { id?: string; name?: string } | null;
    const list = projectsByUser.get(pm.user_id) ?? [];
    list.push({
      projectId: pm.project_id,
      projectName: proj?.name ?? 'Unknown',
      teamRole: pm.team_role,
    });
    projectsByUser.set(pm.user_id, list);
  }

  const users = (memberships ?? []).map((m) => {
    const profile = m.profiles as unknown as {
      id: string;
      email: string;
      full_name: string;
      department: string;
      is_active: boolean;
      created_at: string;
    };
    return {
      id: profile.id,
      email: profile.email,
      fullName: profile.full_name,
      department: profile.department,
      role: m.role,
      isActive: profile.is_active && m.is_active,
      createdAt: profile.created_at,
      projects: projectsByUser.get(profile.id) ?? [],
    };
  });

  return NextResponse.json({ users });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { roles: ['ADMIN'] });
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = createUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid user payload.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const { email, password, fullName, department, role, projectIds } = parsed.data;

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });

  if (createError || !created.user) {
    return NextResponse.json(
      { error: createError?.message || 'Unable to create auth user.' },
      { status: 400 }
    );
  }

  const newUserId = created.user.id;

  await admin
    .from('profiles')
    .upsert({
      id: newUserId,
      email,
      full_name: fullName,
      department,
      is_active: true,
    });

  const { error: memError } = await admin
    .from('organization_members')
    .upsert(
      {
        organization_id: auth.user.organizationId,
        user_id: newUserId,
        role,
        assigned_by: auth.user.id,
        is_active: true,
      },
      { onConflict: 'user_id' }
    );

  if (memError) {
    return NextResponse.json({ error: memError.message }, { status: 500 });
  }

  if (projectIds.length > 0) {
    const teamRole = role === 'MANAGER' ? 'lead' : 'member';
    await admin.from('project_members').upsert(
      projectIds.map((projectId) => ({
        project_id: projectId,
        user_id: newUserId,
        team_role: teamRole,
        assigned_by: auth.user.id,
      })),
      { onConflict: 'project_id,user_id' }
    );
  }

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: 'user.create',
    resourceType: 'user',
    resourceId: newUserId,
    metadata: { email, role, department, projectIds },
  });

  return NextResponse.json(
    {
      user: {
        id: newUserId,
        email,
        fullName,
        department,
        role,
        isActive: true,
      },
    },
    { status: 201 }
  );
}
