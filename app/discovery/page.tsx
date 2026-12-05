'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  GitCompare,
  History,
  Info,
  Lightbulb,
  Loader2,
  Radar,
  X,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState } from '@/components/layout/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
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

interface DiscoveryAlertRow {
  id: string;
  project_id: string;
  trigger_type?: string;
  historical_project_name?: string;
  historical_problem?: string;
  original_document_id?: string | null;
  current_issue: string;
  historical_solution: string;
  historical_source: string;
  historical_date: string;
  similarity: number;
  rationale: string;
  recommendation: string;
  uncertainty_note?: string;
  contradiction_note?: string | null;
  match_kind?: 'forgotten_solution' | 'contradiction' | 'outdated_record';
  supporting_excerpts?: string[];
  status: 'new' | 'reviewed' | 'dismissed';
  created_at: string;
  projects: { id: string; name: string } | null;
}

const similarityTone = (score: number) =>
  score >= 90 ? 'text-destructive' : score >= 80 ? 'text-warning' : 'text-primary';

export default function DiscoveryPage() {
  const { user } = useAuth();
  const [alerts, setAlerts] = useState<DiscoveryAlertRow[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Run Discovery Scan dialog
  const [scanOpen, setScanOpen] = useState(false);
  const [scanProjectId, setScanProjectId] = useState('');
  const [scanTitle, setScanTitle] = useState('');
  const [scanDesc, setScanDesc] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanInfo, setScanInfo] = useState<string | null>(null);

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [alertRes, projRes] = await Promise.all([
        fetch('/api/discoveries', { cache: 'no-store' }),
        fetch('/api/projects', { cache: 'no-store' }),
      ]);
      const alertData = await alertRes.json();
      const projData = await projRes.json();
      if (!alertRes.ok) throw new Error(alertData.error || 'Failed to load discovery alerts.');
      const loadedAlerts: DiscoveryAlertRow[] = alertData.alerts ?? [];
      setAlerts(loadedAlerts);
      if (loadedAlerts.length > 0 && !expanded) {
        setExpanded(loadedAlerts[0].id);
      }
      const projs: ProjectOption[] = projData.projects ?? [];
      setProjects(projs);
      if (!scanProjectId && projs.length > 0) setScanProjectId(projs[0].id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load discovery alerts.');
    } finally {
      setLoading(false);
    }
  }, [expanded, scanProjectId]);

  useEffect(() => {
    if (user) loadAlerts();
  }, [user, loadAlerts]);

  const updateAlertStatus = async (id: string, status: 'reviewed' | 'dismissed') => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/discoveries/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update alert.');
      setAlerts((prev) => prev.map((a) => (a.id === id ? data.alert : a)));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Status update failed.');
    }
  };

  const handleRunScan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scanProjectId || !scanTitle.trim() || !scanDesc.trim()) return;
    setScanning(true);
    setErrorMsg(null);
    setScanInfo(null);
    try {
      const res = await fetch('/api/discoveries/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: scanProjectId,
          title: scanTitle,
          description: scanDesc,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Discovery scan failed.');
      const sum = data.summary;
      setScanInfo(
        sum?.skippedReason
          ? sum.skippedReason
          : `Evaluated ${sum?.candidatesEvaluated ?? 0} historical candidate(s); created ${sum?.alertsCreated ?? 0} new alert(s).`
      );
      setScanTitle('');
      setScanDesc('');
      setScanOpen(false);
      await loadAlerts();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Discovery scan failed.');
    } finally {
      setScanning(false);
    }
  };

  const handleDownloadOriginal = async (docId: string) => {
    try {
      const res = await fetch(`/api/documents/${docId}/download`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to download source document.');
      window.open(data.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const strongest = alerts.length > 0 ? Math.max(...alerts.map((a) => a.similarity)) : 0;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Forgotten Knowledge Discovery"
        description="Proactive semantic matching connecting current project problems and decisions with historical solutions, explanations, and uncertainty caveats."
        actions={
          <Dialog open={scanOpen} onOpenChange={setScanOpen}>
            <DialogTrigger asChild>
              <Button size="sm" disabled={projects.length === 0}>
                <Radar className="mr-2 h-4 w-4" /> Scan for historical knowledge
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle>Run proactive discovery scan</DialogTitle>
                <DialogDescription>
                  Embeds a current issue or technical discussion and searches authorized historical projects via pgvector + Gemini.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleRunScan} className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Current project</Label>
                  <Select value={scanProjectId} onValueChange={setScanProjectId}>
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
                  <Label>Current issue or decision title</Label>
                  <Input
                    value={scanTitle}
                    onChange={(e) => setScanTitle(e.target.value)}
                    placeholder="e.g. Intermittent offline write loss on mobile client"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Technical context / description</Label>
                  <Textarea
                    rows={4}
                    value={scanDesc}
                    onChange={(e) => setScanDesc(e.target.value)}
                    placeholder="Describe symptoms, constraints, or decision rationale…"
                    required
                  />
                </div>
                <Button type="submit" className="w-full" disabled={scanning}>
                  {scanning ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Scanning historical memory…
                    </>
                  ) : (
                    'Run discovery scan'
                  )}
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        }
      />

      {scanInfo && (
        <Alert className="mb-5 border-primary/40 bg-primary/10 text-primary">
          <Info className="h-4 w-4" />
          <AlertDescription className="text-xs">{scanInfo}</AlertDescription>
        </Alert>
      )}

      {errorMsg && (
        <Alert variant="destructive" className="mb-5 border-destructive/50 bg-destructive/10">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="text-xs">{errorMsg}</AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">Open alerts</p>
            <AlertTriangle className="h-4 w-4 text-warning" />
          </div>
          <p className="mt-2 text-2xl font-semibold">
            {alerts.filter((a) => a.status === 'new').length}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">Reviewed</p>
            <CheckCircle2 className="h-4 w-4 text-success" />
          </div>
          <p className="mt-2 text-2xl font-semibold">
            {alerts.filter((a) => a.status === 'reviewed').length}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">Strongest match</p>
            <History className="h-4 w-4 text-primary" />
          </div>
          <p className="mt-2 text-2xl font-semibold">{strongest}%</p>
        </div>
      </div>

      <div className="mt-6 space-y-5">
        {loading ? (
          <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-primary" /> Loading discovery alerts…
          </div>
        ) : alerts.length === 0 ? (
          <EmptyState
            icon={History}
            title="No discovery alerts detected yet"
            description="Add a new problem, decision, or report, or run a manual discovery scan to surface historical matches."
          />
        ) : (
          alerts.map((alert) => (
            <AlertCard
              key={alert.id}
              alert={alert}
              expanded={expanded === alert.id}
              onToggle={() => setExpanded(expanded === alert.id ? null : alert.id)}
              onReviewed={() => updateAlertStatus(alert.id, 'reviewed')}
              onDismiss={() => updateAlertStatus(alert.id, 'dismissed')}
              onDownloadOriginal={handleDownloadOriginal}
            />
          ))
        )}
      </div>
    </div>
  );
}

function AlertCard({
  alert,
  expanded,
  onToggle,
  onReviewed,
  onDismiss,
  onDownloadOriginal,
}: {
  alert: DiscoveryAlertRow;
  expanded: boolean;
  onToggle: () => void;
  onReviewed: () => void;
  onDismiss: () => void;
  onDownloadOriginal: (docId: string) => void;
}) {
  const excerpts = Array.isArray(alert.supporting_excerpts)
    ? alert.supporting_excerpts
    : [];

  return (
    <article
      className={cn(
        'rounded-xl border bg-card transition-colors',
        alert.status === 'new' ? 'border-warning/40' : 'border-border'
      )}
    >
      <button onClick={onToggle} className="w-full px-5 py-4 text-left">
        <div className="flex flex-wrap items-center gap-2.5">
          <Badge
            variant="outline"
            className={cn(
              'shrink-0',
              alert.similarity >= 90
                ? 'border-destructive/40 text-destructive'
                : alert.similarity >= 80
                  ? 'border-warning/40 text-warning'
                  : 'border-primary/40 text-primary'
            )}
          >
            {alert.similarity}% similarity
          </Badge>
          {alert.match_kind === 'contradiction' && (
            <Badge variant="outline" className="shrink-0 border-destructive/40 text-destructive text-[10px]">
              <GitCompare className="mr-1 h-3 w-3" /> Contradiction check
            </Badge>
          )}
          {alert.match_kind === 'outdated_record' && (
            <Badge variant="outline" className="shrink-0 border-warning/40 text-warning text-[10px]">
              Outdated record
            </Badge>
          )}
          <p className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
            {alert.current_issue}
          </p>
          {alert.status === 'new' ? (
            <Badge variant="outline" className="shrink-0 border-warning/40 text-warning text-[10px]">
              New
            </Badge>
          ) : alert.status === 'reviewed' ? (
            <Badge variant="outline" className="shrink-0 border-success/40 text-success text-[10px]">
              Reviewed
            </Badge>
          ) : (
            <Badge variant="outline" className="shrink-0 border-border text-muted-foreground text-[10px]">
              Dismissed
            </Badge>
          )}
        </div>
        <div className="mt-3 flex items-center gap-3">
          <Progress value={alert.similarity} className="h-1.5 flex-1" />
          <span className={cn('text-xs font-medium', similarityTone(alert.similarity))}>
            {alert.historical_project_name || 'Historical Archive'}
          </span>
        </div>
      </button>

      {expanded && (
        <div className="border-t border-border px-5 py-5 space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-destructive/25 bg-destructive/5 p-4">
              <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-destructive">
                <AlertTriangle className="h-3.5 w-3.5" /> Current problem / trigger
              </p>
              <p className="mt-2 text-sm leading-relaxed text-foreground">{alert.current_issue}</p>
              <p className="mt-2 text-[11px] text-muted-foreground">
                Project: {alert.projects?.name || 'Current Project'} · Trigger: {alert.trigger_type || 'problem'}
              </p>
            </div>

            <div className="rounded-lg border border-success/25 bg-success/5 p-4">
              <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-success">
                <Archive className="h-3.5 w-3.5" /> Historical match &amp; previous solution
              </p>
              {alert.historical_problem && (
                <p className="mt-2 text-xs font-medium text-foreground">
                  Historical problem: {alert.historical_problem}
                </p>
              )}
              <p className="mt-1.5 text-sm leading-relaxed text-foreground">
                {alert.historical_solution}
              </p>
              <p className="mt-2 text-[11px] text-muted-foreground">
                Previous project: {alert.historical_project_name || 'Archive'} · Source: {alert.historical_source} ·{' '}
                {new Date(alert.historical_date).toLocaleDateString('en-US', {
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                })}
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-secondary/40 p-4">
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Why this historical knowledge is relevant
            </p>
            <p className="mt-2 text-sm leading-relaxed text-foreground">{alert.rationale}</p>
          </div>

          {excerpts.length > 0 && (
            <div className="rounded-lg border border-border bg-card p-4">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Supporting excerpts from original record
              </p>
              <ul className="mt-2 space-y-1.5">
                {excerpts.map((ex, idx) => (
                  <li
                    key={idx}
                    className="border-l-2 border-primary/40 pl-3 text-xs italic text-muted-foreground"
                  >
                    &ldquo;{ex}&rdquo;
                  </li>
                ))}
              </ul>
            </div>
          )}

          {alert.contradiction_note && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4">
              <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-destructive">
                <GitCompare className="h-3.5 w-3.5" /> Contradiction / outdated record notice
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-foreground">
                {alert.contradiction_note}
              </p>
            </div>
          )}

          <div className="flex items-start gap-3 rounded-lg border border-primary/25 bg-primary/5 p-4">
            <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-primary">
                Recommendation
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-foreground">
                {alert.recommendation}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-warning">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              <strong>Uncertainty &amp; verification note:</strong>{' '}
              {alert.uncertainty_note ||
                'Semantic similarity is not proof of an identical root cause. Review the original source before applying historical fixes.'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button size="sm" variant="secondary" onClick={onReviewed}>
              <Eye className="mr-2 h-3.5 w-3.5" /> Mark reviewed
            </Button>
            <Button size="sm" variant="ghost" onClick={onDismiss}>
              <X className="mr-2 h-3.5 w-3.5" /> Dismiss
            </Button>
            {alert.original_document_id && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => onDownloadOriginal(alert.original_document_id!)}
              >
                <Download className="mr-2 h-3.5 w-3.5" /> Download original document
              </Button>
            )}
            <span className="ml-auto flex items-center gap-1 text-[11px] text-muted-foreground">
              <FileText className="h-3 w-3" /> {alert.historical_source} ·{' '}
              <Clock className="ml-1 h-3 w-3" />{' '}
              {new Date(alert.created_at).toLocaleString()}
            </span>
          </div>
        </div>
      )}
    </article>
  );
}
