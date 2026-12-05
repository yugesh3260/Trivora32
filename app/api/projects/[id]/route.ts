import { NextResponse } from 'next/server';
import { z } from 'zod';
import { blockDemoDestructiveAction, requireApiAuth, writeAuditLog } from '@/lib/auth/server';

const updateProjectSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).optional(),
  status: z.enum(['active', 'archived']).optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  const auth = await requireApiAuth(request, {
    roles: ['ADMIN', 'MANAGER'],
    projectId: params.id,
  });
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = updateProjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid project update payload.', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { data, error } = await auth.supabase
    .from('projects')
    .update(parsed.data)
    .eq('id', params.id)
    .eq('organization_id', auth.user.organizationId)
    .select('*')
    .single();

  if (error || !data) {
    return NextResponse.json({ error: error?.message || 'Project not found.' }, { status: 404 });
  }

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: 'project.update',
    resourceType: 'project',
    resourceId: params.id,
    projectId: params.id,
    metadata: parsed.data,
  });

  return NextResponse.json({ project: data });
}

export async function DELETE(
  request: Request,
  { params }: { params: { id: string } }
) {
  const auth = await requireApiAuth(request, { roles: ['ADMIN'] });
  if (!auth.ok) return auth.response;

  const demoBlocked = blockDemoDestructiveAction(auth.user, 'Deleting projects');
  if (demoBlocked) return demoBlocked;

  const { error } = await auth.supabase
    .from('projects')
    .delete()
    .eq('id', params.id)
    .eq('organization_id', auth.user.organizationId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 403 });
  }

  await writeAuditLog({
    organizationId: auth.user.organizationId,
    actorId: auth.user.id,
    actorEmail: auth.user.email,
    actorRole: auth.user.role,
    action: 'project.delete',
    resourceType: 'project',
    resourceId: params.id,
  });

  return NextResponse.json({ ok: true });
}
