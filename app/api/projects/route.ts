import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth, writeAuditLog } from '@/lib/auth/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isSupabaseServerConfigured } from '@/lib/demo/session';
import { getDemoProjectsForUser } from '@/lib/demo/server-store';

const createProjectSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional().default(''),
});

function toSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if (!auth.ok) return auth.response;

  if (!isSupabaseServerConfigured()) {
    return NextResponse.json({ projects: getDemoProjectsForUser(auth.user) });
  }

  const { data: projects, error } = await auth.supabase
    .from('projects')
    .select(
      `
      id,
      name,
      slug,
      description,
      status,
      created_at,
      project_members (
        id,
        user_id,
        team_role,
        profiles!project_members_user_id_fkey (
          id,
          email,
          full_name,
          department,
          is_active
        )
      )
    `
    )
    .eq('organization_id', auth.user.organizationId)
    .order('created_at', { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ projects: projects ?? [] });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { roles: ['ADMIN'] });
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = createProjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid project payload.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const slugBase = toSlug(parsed.data.name) || 'project';
  const slug = `${slugBase}-${Date.now().toString(36).slice(-4)}`;
  const admin = createSupabaseAdminClient();

  const { data: created, error } = await admin
    .from('projects')
    .insert({
      organization_id: auth.user.organizationId,
      name: parsed.data.name,
      slug,
      description: parsed.data.description,
      created_by: auth.user.id,
    })
    .select('id, name, slug, description, status, created_at')
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: 'project.create',
    resourceType: 'project',
    resourceId: created.id,
    projectId: created.id,
    metadata: { name: created.name },
  });

  return NextResponse.json({ project: created }, { status: 201 });
}
