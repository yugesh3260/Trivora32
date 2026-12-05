'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Loader2,
  Pencil,
  ShieldAlert,
  UserPlus,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { SectionCard } from '@/components/layout/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAuth } from '@/components/providers/auth-provider';
import { ALL_ROLES, ROLE_META, type AppRole } from '@/lib/auth/rbac';

interface OrgUserRow {
  id: string;
  email: string;
  fullName: string;
  department: string;
  role: AppRole;
  isActive: boolean;
  createdAt: string;
  projects: { projectId: string; projectName: string; teamRole: string }[];
}

interface AuditLogRow {
  id: string;
  actor_email: string | null;
  actor_role: AppRole | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export default function AdminPage() {
  const { user, loading: authLoading } = useAuth();
  const [users, setUsers] = useState<OrgUserRow[]>([]);
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create user dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [department, setDepartment] = useState('');
  const [role, setRole] = useState<AppRole>('EMPLOYEE');
  const [creating, setCreating] = useState(false);

  // Edit user dialog
  const [editUser, setEditUser] = useState<OrgUserRow | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [editDepartment, setEditDepartment] = useState('');
  const [savingUser, setSavingUser] = useState(false);

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [usersRes, logsRes] = await Promise.all([
        fetch('/api/admin/users', { cache: 'no-store' }),
        fetch('/api/admin/audit-logs', { cache: 'no-store' }),
      ]);
      const usersData = await usersRes.json();
      const logsData = await logsRes.json();
      if (!usersRes.ok) throw new Error(usersData.error || 'Failed to load users.');
      if (!logsRes.ok) throw new Error(logsData.error || 'Failed to load audit logs.');
      setUsers(usersData.users ?? []);
      setLogs(logsData.logs ?? []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load admin console.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'ADMIN') {
      loadAdminData();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [user, authLoading, loadAdminData]);

  if (!authLoading && user && user.role !== 'ADMIN') {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-destructive/40 bg-destructive/10">
          <ShieldAlert className="h-6 w-6 text-destructive" />
        </div>
        <h1 className="mt-4 text-xl font-semibold text-foreground">
          Administrator Access Required
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          User management, role assignment, and audit logs are restricted to organization Admins.
        </p>
        <Button asChild size="sm" className="mt-5">
          <Link href="/">Return to Overview</Link>
        </Button>
      </div>
    );
  }

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, fullName, department, role }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create user.');
      setEmail('');
      setPassword('');
      setFullName('');
      setDepartment('');
      setRole('EMPLOYEE');
      setCreateOpen(false);
      await loadAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'User creation failed.');
    } finally {
      setCreating(false);
    }
  };

  const handleRoleChange = async (userId: string, nextRole: AppRole) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/users/${userId}/role`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: nextRole }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update role.');
      await loadAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Role assignment failed.');
    }
  };

  const handleToggleActive = async (target: OrgUserRow) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/users/${target.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !target.isActive }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update account status.');
      await loadAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Status update failed.');
    }
  };

  const handleSaveUserEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUser) return;
    setSavingUser(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/users/${editUser.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: editFullName,
          department: editDepartment,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update user.');
      setEditUser(null);
      await loadAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'User update failed.');
    } finally {
      setSavingUser(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Admin & Audit Console"
        description="Manage organizational users, assign RBAC roles, and inspect security audit logs."
        actions={
          <Dialog open={createOpen} onOpenChange={setCreateOpen}>
            <DialogTrigger asChild>
              <Button size="sm">
                <UserPlus className="mr-2 h-4 w-4" /> Create user
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Create organization user</DialogTitle>
                <DialogDescription>
                  Provisions a Supabase Auth account and authoritative organization role.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleCreateUser} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="u-name">Full name</Label>
                  <Input
                    id="u-name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="u-email">Work email</Label>
                  <Input
                    id="u-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="u-pass">Temporary password</Label>
                  <Input
                    id="u-pass"
                    type="password"
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="u-dept">Department</Label>
                    <Input
                      id="u-dept"
                      value={department}
                      onChange={(e) => setDepartment(e.target.value)}
                      placeholder="Engineering"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Organization role</Label>
                    <Select value={role} onValueChange={(v) => setRole(v as AppRole)}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ALL_ROLES.map((r) => (
                          <SelectItem key={r} value={r}>
                            {ROLE_META[r].label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <Button type="submit" className="w-full" disabled={creating}>
                  {creating ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Creating user…
                    </>
                  ) : (
                    'Create user'
                  )}
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        }
      />

      {errorMsg && (
        <Alert variant="destructive" className="mb-6 border-destructive/50 bg-destructive/10">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="text-xs">{errorMsg}</AlertDescription>
        </Alert>
      )}

      <Tabs defaultValue="users" className="space-y-6">
        <TabsList>
          <TabsTrigger value="users">Users &amp; Roles ({users.length})</TabsTrigger>
          <TabsTrigger value="audit">Audit Logs ({logs.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="users">
          <SectionCard
            title="Organization directory"
            description="Role changes update organization_memberships server-side and are recorded in audit_logs."
            contentClassName="p-0"
          >
            {loading ? (
              <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-primary" /> Loading users…
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                      <th className="px-5 py-3 font-medium">User</th>
                      <th className="px-4 py-3 font-medium">Department</th>
                      <th className="px-4 py-3 font-medium">Projects</th>
                      <th className="px-4 py-3 font-medium">Role</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-5 py-3 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => {
                      const isSelf = u.id === user?.id;
                      return (
                        <tr key={u.id} className="border-b border-border/60 last:border-0">
                          <td className="px-5 py-3.5">
                            <p className="font-medium text-foreground">{u.fullName}</p>
                            <p className="text-xs text-muted-foreground">{u.email}</p>
                          </td>
                          <td className="px-4 py-3.5 text-xs text-muted-foreground">
                            {u.department || '—'}
                          </td>
                          <td className="px-4 py-3.5 text-xs text-muted-foreground">
                            {u.projects.length === 0
                              ? 'None'
                              : u.projects.map((p) => p.projectName).join(', ')}
                          </td>
                          <td className="px-4 py-3.5">
                            <Select
                              value={u.role}
                              disabled={isSelf}
                              onValueChange={(v) => handleRoleChange(u.id, v as AppRole)}
                            >
                              <SelectTrigger className="h-8 w-[130px] text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {ALL_ROLES.map((r) => (
                                  <SelectItem key={r} value={r}>
                                    {ROLE_META[r].label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </td>
                          <td className="px-4 py-3.5">
                            <Badge
                              variant="outline"
                              className={
                                u.isActive
                                  ? 'border-success/40 text-success text-[10px]'
                                  : 'border-destructive/40 text-destructive text-[10px]'
                              }
                            >
                              {u.isActive ? 'Active' : 'Deactivated'}
                            </Badge>
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <div className="inline-flex items-center gap-1">
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8"
                                onClick={() => {
                                  setEditUser(u);
                                  setEditFullName(u.fullName);
                                  setEditDepartment(u.department);
                                }}
                                aria-label="Edit user"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={isSelf}
                                onClick={() => handleToggleActive(u)}
                                className="text-xs"
                              >
                                {u.isActive ? 'Deactivate' : 'Reactivate'}
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </TabsContent>

        <TabsContent value="audit">
          <SectionCard
            title="Security & administrative audit logs"
            description="Immutable append-only record of authentication, role assignments, and approvals."
            contentClassName="p-0"
          >
            {logs.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                No audit events recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-xs">
                  <thead>
                    <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                      <th className="px-5 py-3 font-medium">Timestamp</th>
                      <th className="px-4 py-3 font-medium">Actor</th>
                      <th className="px-4 py-3 font-medium">Action</th>
                      <th className="px-4 py-3 font-medium">Resource</th>
                      <th className="px-5 py-3 font-medium">Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.map((log) => (
                      <tr key={log.id} className="border-b border-border/60 last:border-0">
                        <td className="px-5 py-3 text-muted-foreground whitespace-nowrap">
                          {new Date(log.created_at).toLocaleString()}
                        </td>
                        <td className="px-4 py-3">
                          <span className="text-foreground">{log.actor_email || 'System'}</span>
                          {log.actor_role && (
                            <Badge variant="outline" className="ml-2 text-[10px]">
                              {log.actor_role}
                            </Badge>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-primary">{log.action}</td>
                        <td className="px-4 py-3 text-muted-foreground">
                          {log.resource_type}
                        </td>
                        <td className="px-5 py-3 font-mono text-[11px] text-muted-foreground">
                          {JSON.stringify(log.metadata)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </TabsContent>
      </Tabs>

      <Dialog open={!!editUser} onOpenChange={(open) => !open && setEditUser(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit user profile</DialogTitle>
            <DialogDescription>
              Update name or department for {editUser?.email}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveUserEdit} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Full name</Label>
              <Input
                value={editFullName}
                onChange={(e) => setEditFullName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label>Department</Label>
              <Input
                value={editDepartment}
                onChange={(e) => setEditDepartment(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full" disabled={savingUser}>
              {savingUser ? 'Saving…' : 'Save user'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
