'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Flag,
  Loader2,
  MessageSquare,
  Plus,
  ShieldAlert,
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
import { cn } from '@/lib/utils';

interface ProjectOption {
  id: string;
  name: string;
}

interface TimelineRow {
  id: string;
  date: string;
  title: string;
  description: string;
  projectId: string;
  project: string;
  kind: 'decision' | 'milestone' | 'discussion' | 'incident' | 'update' | 'solution' | 'event';
  participants: string[];
}

const kindMeta: Record<
  TimelineRow['kind'],
  { label: string; icon: React.ElementType; color: string }
> = {
  decision: { label: 'Decision', icon: CheckCircle2, color: 'text-warning' },
  milestone: { label: 'Report', icon: Flag, color: 'text-success' },
  update: { label: 'Project Update', icon: Flag, color: 'text-primary' },
  discussion: { label: 'Discussion / Transcript', icon: MessageSquare, color: 'text-primary' },
  solution: { label: 'Solution', icon: CheckCircle2, color: 'text-success' },
  event: { label: 'Important Event', icon: CalendarClock, color: 'text-accent' },
  incident: { label: 'Problem / Incident', icon: ShieldAlert, color: 'text-destructive' },
};

export default function TimelinePage() {
  const { user } = useAuth();
  const [events, setEvents] = useState<TimelineRow[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectFilter, setProjectFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create Report / Meeting Transcript / Project Update dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [projectId, setProjectId] = useState('');
  const [reportType, setReportType] = useState<'report' | 'project_update' | 'meeting_transcript'>(
    'meeting_transcript'
  );
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [participantsText, setParticipantsText] = useState('');
  const [saving, setSaving] = useState(false);

  const loadTimeline = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [tlRes, projRes] = await Promise.all([
        fetch(`/api/timeline?projectId=${encodeURIComponent(projectFilter)}`, {
          cache: 'no-store',
        }),
        fetch('/api/projects', { cache: 'no-store' }),
      ]);
      const tlData = await tlRes.json();
      const projData = await projRes.json();
      if (!tlRes.ok) throw new Error(tlData.error || 'Failed to load timeline.');
      setEvents(tlData.events ?? []);
      const projs: ProjectOption[] = projData.projects ?? [];
      setProjects(projs);
      if (!projectId && projs.length > 0) setProjectId(projs[0].id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load timeline.');
    } finally {
      setLoading(false);
    }
  }, [projectFilter, projectId]);

  useEffect(() => {
    if (user) loadTimeline();
  }, [user, loadTimeline]);

  const handleCreateReport = async (submissionStatus: 'DRAFT' | 'SUBMITTED') => {
    if (!projectId || !title.trim() || !body.trim()) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const participants = participantsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          reportType,
          title,
          body,
          participants,
          submissionStatus,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save entry.');
      setTitle('');
      setBody('');
      setParticipantsText('');
      setCreateOpen(false);
      await loadTimeline();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Create failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Organizational Timeline"
        description="Chronological record of project reports, meeting transcripts, decisions, and reported problems."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select value={projectFilter} onValueChange={setProjectFilter}>
              <SelectTrigger className="w-[190px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All projects</SelectItem>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Dialog open={createOpen} onOpenChange={setCreateOpen}>
              <DialogTrigger asChild>
                <Button size="sm" disabled={projects.length === 0}>
                  <Plus className="mr-2 h-4 w-4" /> Add Report / Transcript
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-lg">
                <DialogHeader>
                  <DialogTitle>Record report or meeting transcript</DialogTitle>
                  <DialogDescription>
                    Persists to PostgreSQL and creates a tracked submission for Manager/Admin review.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Project</Label>
                      <Select value={projectId} onValueChange={setProjectId}>
                        <SelectTrigger>
                          <SelectValue placeholder="Project" />
                        </SelectTrigger>
                        <SelectContent>
                          {projects.map((p) => (
                            <SelectItem key={p.id} value={p.id}>
                              {p.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Entry type</Label>
                      <Select
                        value={reportType}
                        onValueChange={(v) =>
                          setReportType(v as 'report' | 'project_update' | 'meeting_transcript')
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="meeting_transcript">Meeting Transcript</SelectItem>
                          <SelectItem value="report">Report</SelectItem>
                          <SelectItem value="project_update">Project Update</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Title</Label>
                    <Input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g. Atlas Architecture Sync — Dec 5"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Participants (comma-separated)</Label>
                    <Input
                      value={participantsText}
                      onChange={(e) => setParticipantsText(e.target.value)}
                      placeholder="Maya Lindqvist, Daniel Okafor"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Notes / Transcript body</Label>
                    <Textarea
                      rows={5}
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                      placeholder="Minimum 10 characters…"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={saving}
                      onClick={() => handleCreateReport('DRAFT')}
                    >
                      Save draft
                    </Button>
                    <Button
                      type="button"
                      disabled={saving}
                      onClick={() => handleCreateReport('SUBMITTED')}
                    >
                      {saving ? 'Submitting…' : 'Submit entry'}
                    </Button>
                  </div>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        }
      />

      {errorMsg && (
        <Alert variant="destructive" className="mb-5 border-destructive/50 bg-destructive/10">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="text-xs">{errorMsg}</AlertDescription>
        </Alert>
      )}

      <SectionCard title={`${events.length} events`} description="Newest first from PostgreSQL.">
        {loading ? (
          <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-primary" /> Loading timeline…
          </div>
        ) : events.length === 0 ? (
          <EmptyState
            icon={CalendarClock}
            title="No timeline events yet"
            description="Record a meeting transcript, report, project update, decision, or problem to populate the timeline."
          />
        ) : (
          <ol className="relative space-y-8 border-l border-border pl-6">
            {events.map((event) => {
              const { label, icon: Icon, color } = kindMeta[event.kind];
              return (
                <li key={event.id} className="relative">
                  <span
                    className={cn(
                      'absolute -left-[37px] flex h-6 w-6 items-center justify-center rounded-full border border-border bg-card',
                      color
                    )}
                  >
                    <Icon className="h-3 w-3" />
                  </span>
                  <div className="rounded-lg border border-border bg-secondary/30 p-4 transition-colors hover:border-primary/30">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary" className="text-[10px]">
                        {event.project}
                      </Badge>
                      <Badge variant="outline" className="text-[10px] border-border text-muted-foreground">
                        {label}
                      </Badge>
                      <span className="ml-auto flex items-center gap-1 text-[11px] text-muted-foreground">
                        <CalendarClock className="h-3 w-3" />
                        {new Date(event.date).toLocaleDateString('en-US', {
                          year: 'numeric',
                          month: 'long',
                          day: 'numeric',
                        })}
                      </span>
                    </div>
                    <h3 className="mt-2 text-sm font-medium text-foreground">{event.title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                      {event.description}
                    </p>
                    {event.participants.length > 0 && (
                      <p className="mt-2 text-[11px] text-muted-foreground/70">
                        Participants: {event.participants.join(', ')}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </SectionCard>
    </div>
  );
}
