'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ClipboardCheck,
  FolderKanban,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState, SectionCard } from '@/components/layout/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Alert, AlertDescription } from '@/components/ui/alert';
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

interface ProjectMemberRow {
  id: string;
  user_id: string;
  team_role: 'lead' | 'member';
  profiles: {
    id: string;
    email: string;
    full_name: string;
    department: string;
    is_active: boolean;
  } | null;
}

interface ProjectRow {
  id: string;
  name: string;
  slug: string;
  description: string;
  status: 'active' | 'archived';
  created_at: string;
  project_members: ProjectMemberRow[];
}

interface DirectoryMember {
  id: string;
  email: string;
  fullName: string;
  department: string;
  role: 'ADMIN' | 'MANAGER' | 'EMPLOYEE';
}

export default function ProjectsPage() {
  const { user, refreshUser } = useAuth();
  const canCreateProject = user?.role === 'ADMIN';
  const canManageTeams = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [directory, setDirectory] = useState<DirectoryMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create project dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [creating, setCreating] = useState(false);

  // Assign member dialog
  const [assignProject, setAssignProject] = useState<ProjectRow | null>(null);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [selectedTeamRole, setSelectedTeamRole] = useState<'lead' | 'member'>('member');
  const [assigning, setAssigning] = useState(false);

  // Edit project dialog
  const [editProject, setEditProject] = useState<ProjectRow | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editStatus, setEditStatus] = useState<'active' | 'archived'>('active');
  const [savingProject, setSavingProject] = useState(false);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/projects', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load projects.');
      setProjects(data.projects ?? []);

      if (canManageTeams) {
        const dirRes = await fetch('/api/team/directory', { cache: 'no-store' });
        if (dirRes.ok) {
          const dirData = await dirRes.json();
          setDirectory(dirData.members ?? []);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load projects.');
    } finally {
      setLoading(false);
    }
  }, [canManageTeams]);

  useEffect(() => {
    if (user) loadProjects();
  }, [user, loadProjects]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName, description: newDesc }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create project.');
      setNewName('');
      setNewDesc('');
      setCreateOpen(false);
      await loadProjects();
      await refreshUser();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Create failed.');
    } finally {
      setCreating(false);
    }
  };

  const handleAssignMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignProject || !selectedUserId) return;
    setAssigning(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/projects/${assignProject.id}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: selectedUserId,
          teamRole: selectedTeamRole,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to assign member.');
      setSelectedUserId('');
      setAssignProject(null);
      await loadProjects();
      await refreshUser();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Assignment failed.');
    } finally {
      setAssigning(false);
    }
  };

  const handleRemoveMember = async (projectId: string, userId: string) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/members`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to remove member.');
      await loadProjects();
      await refreshUser();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Removal failed.');
    }
  };

  const handleSaveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editProject) return;
    setSavingProject(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/projects/${editProject.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editName,
          description: editDesc,
          status: editStatus,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update project.');
      setEditProject(null);
      await loadProjects();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Project update failed.');
    } finally {
      setSavingProject(false);
    }
  };

  const handleDeleteProject = async (projectId: string) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/projects/${projectId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete project.');
      await loadProjects();
      await refreshUser();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Projects & Teams"
        description={
          user?.role === 'ADMIN'
            ? 'Manage all organizational projects and team assignments.'
            : user?.role === 'MANAGER'
              ? 'Manage assigned projects and team members within your scope.'
              : 'View projects you are assigned to and submit updates or reports.'
        }
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href="/submissions">
                <ClipboardCheck className="mr-2 h-4 w-4" /> Submissions
              </Link>
            </Button>
            {canCreateProject && (
              <Dialog open={createOpen} onOpenChange={setCreateOpen}>
                <DialogTrigger asChild>
                  <Button size="sm">
                    <Plus className="mr-2 h-4 w-4" /> New project
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Create organization project</DialogTitle>
                    <DialogDescription>
                      Only administrators can create new projects.
                    </DialogDescription>
                  </DialogHeader>
                  <form onSubmit={handleCreateProject} className="space-y-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="proj-name">Project name</Label>
                      <Input
                        id="proj-name"
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        placeholder="e.g. Orion Security Mesh"
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="proj-desc">Description</Label>
                      <Textarea
                        id="proj-desc"
                        value={newDesc}
                        onChange={(e) => setNewDesc(e.target.value)}
                        placeholder="Project goals and scope…"
                        rows={3}
                      />
                    </div>
                    <Button type="submit" className="w-full" disabled={creating}>
                      {creating ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Creating…
                        </>
                      ) : (
                        'Create project'
                      )}
                    </Button>
                  </form>
                </DialogContent>
              </Dialog>
            )}
          </div>
        }
      />

      {errorMsg && (
        <Alert variant="destructive" className="mb-6 border-destructive/50 bg-destructive/10">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="text-xs">{errorMsg}</AlertDescription>
        </Alert>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-16 text-sm text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-primary" /> Loading authorized projects…
        </div>
      ) : projects.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="No assigned projects yet"
          description="Ask an administrator or project manager to assign you to a project."
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {projects.map((project) => (
            <SectionCard
              key={project.id}
              title={project.name}
              description={project.description || 'No description provided.'}
              action={
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="border-success/40 text-success text-[10px] capitalize">
                    {project.status}
                  </Badge>
                  {canManageTeams && (
                    <>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        onClick={() => {
                          setEditProject(project);
                          setEditName(project.name);
                          setEditDesc(project.description);
                          setEditStatus(project.status);
                        }}
                        aria-label="Edit project"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setAssignProject(project);
                          setSelectedUserId('');
                          setSelectedTeamRole('member');
                        }}
                      >
                        <UserPlus className="mr-1.5 h-3.5 w-3.5" /> Assign
                      </Button>
                    </>
                  )}
                  {canCreateProject && (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8 text-muted-foreground hover:text-destructive"
                      onClick={() => handleDeleteProject(project.id)}
                      aria-label="Delete project"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              }
            >
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  <Users className="h-3.5 w-3.5" /> Team members ({project.project_members.length})
                </div>
                {project.project_members.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No members assigned yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {project.project_members.map((pm) => (
                      <li
                        key={pm.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border bg-secondary/30 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-foreground">
                            {pm.profiles?.full_name || pm.user_id}
                          </p>
                          <p className="truncate text-[11px] text-muted-foreground">
                            {pm.profiles?.email}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge variant="outline" className="text-[10px] capitalize">
                            {pm.team_role}
                          </Badge>
                          {canManageTeams && pm.user_id !== user?.id && (
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 text-muted-foreground hover:text-destructive"
                              onClick={() => handleRemoveMember(project.id, pm.user_id)}
                              aria-label="Remove team member"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </SectionCard>
          ))}
        </div>
      )}

      <Dialog open={!!assignProject} onOpenChange={(open) => !open && setAssignProject(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Assign member to {assignProject?.name}</DialogTitle>
            <DialogDescription>
              Grant an organization member scoped access to this project.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAssignMember} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Team member</Label>
              <Select value={selectedUserId} onValueChange={setSelectedUserId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select user…" />
                </SelectTrigger>
                <SelectContent>
                  {directory
                    .filter((m) => user?.role === 'ADMIN' || m.role !== 'ADMIN')
                    .map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.fullName} ({m.role}) — {m.email}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Project team role</Label>
              <Select
                value={selectedTeamRole}
                onValueChange={(v) => setSelectedTeamRole(v as 'lead' | 'member')}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="member">Member</SelectItem>
                  <SelectItem value="lead">Lead</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button type="submit" className="w-full" disabled={!selectedUserId || assigning}>
              {assigning ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Assigning…
                </>
              ) : (
                'Save assignment'
              )}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editProject} onOpenChange={(open) => !open && setEditProject(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit project</DialogTitle>
            <DialogDescription>
              Update project details or archive status.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveProject} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Project name</Label>
              <Input value={editName} onChange={(e) => setEditName(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Textarea value={editDesc} onChange={(e) => setEditDesc(e.target.value)} rows={3} />
            </div>
            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select
                value={editStatus}
                onValueChange={(v) => setEditStatus(v as 'active' | 'archived')}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="archived">Archived</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button type="submit" className="w-full" disabled={savingProject}>
              {savingProject ? 'Saving…' : 'Save project'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
