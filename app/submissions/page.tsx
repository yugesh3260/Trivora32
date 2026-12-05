'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FilePlus2,
  History,
  Loader2,
  Pencil,
  Trash2,
  XCircle,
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
import {
  SUBMISSION_STATUS_META,
  SUBMISSION_TYPE_LABELS,
  type AppRole,
  type SubmissionStatus,
  type SubmissionType,
} from '@/lib/auth/rbac';

interface ProjectOption {
  id: string;
  name: string;
}

interface ReviewHistoryRow {
  id: string;
  submission_version: number;
  reviewer_role: AppRole;
  from_status: SubmissionStatus;
  to_status: SubmissionStatus;
  decision: string;
  comments: string;
  created_at: string;
  reviewer: { id: string; full_name: string; email: string } | null;
}

interface SubmissionRow {
  id: string;
  project_id: string;
  author_id: string;
  type: SubmissionType;
  title: string;
  content: string;
  file_name: string | null;
  status: SubmissionStatus;
  version: number;
  review_notes: string | null;
  created_at: string;
  updated_at: string;
  projects: { id: string; name: string } | null;
  author: { id: string; full_name: string; email: string } | null;
  reviews?: ReviewHistoryRow[];
}

export default function SubmissionsPage() {
  const { user } = useAuth();
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [submissions, setSubmissions] = useState<SubmissionRow[]>([]);
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [mineOnly, setMineOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [projectId, setProjectId] = useState('');
  const [subType, setSubType] = useState<SubmissionType>('report');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Edit / Resubmit dialog
  const [editTarget, setEditTarget] = useState<SubmissionRow | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [resubmitComment, setResubmitComment] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Review dialog
  const [reviewTarget, setReviewTarget] = useState<SubmissionRow | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [expandedHistory, setExpandedHistory] = useState<Record<string, boolean>>({});

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [projRes, subRes] = await Promise.all([
        fetch('/api/projects', { cache: 'no-store' }),
        fetch('/api/submissions', { cache: 'no-store' }),
      ]);
      const projData = await projRes.json();
      const subData = await subRes.json();
      if (!subRes.ok) throw new Error(subData.error || 'Failed to load submissions.');
      const loadedProjects: ProjectOption[] = projData.projects ?? [];
      setProjects(loadedProjects);
      if (!projectId && loadedProjects.length > 0) {
        setProjectId(loadedProjects[0].id);
      }
      setSubmissions(subData.submissions ?? []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load submissions.');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (user) loadData();
  }, [user, loadData]);

  const filtered = useMemo(() => {
    return submissions.filter((s) => {
      if (mineOnly && s.author_id !== user?.id) return false;
      if (filterStatus !== 'ALL' && s.status !== filterStatus) return false;
      return true;
    });
  }, [submissions, mineOnly, filterStatus, user?.id]);

  const handleCreate = async (status: 'DRAFT' | 'SUBMITTED') => {
    if (!projectId || !title.trim() || !content.trim()) {
      setErrorMsg('Project, title, and content are required.');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          type: subType,
          title,
          content,
          status,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create submission.');
      setTitle('');
      setContent('');
      setCreateOpen(false);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditSave = async (status: 'DRAFT' | 'SUBMITTED') => {
    if (!editTarget) return;
    setSavingEdit(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/submissions/${editTarget.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: editTitle,
          content: editContent,
          status,
          resubmitComment,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update submission.');
      setEditTarget(null);
      setResubmitComment('');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleReview = async (
    target: SubmissionRow,
    decision: 'START_REVIEW' | 'APPROVED' | 'REJECTED',
    notes: string
  ) => {
    setReviewing(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/submissions/${target.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, reviewNotes: notes }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to review submission.');
      setReviewTarget(null);
      setReviewNotes('');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Review action failed.');
    } finally {
      setReviewing(false);
    }
  };

  const handleDeleteDraft = async (id: string) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/submissions/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete submission.');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const canReviewSubmission = (s: SubmissionRow) => {
    if (!user) return false;
    if (!['SUBMITTED', 'UNDER_REVIEW'].includes(s.status)) return false;
    if (user.role === 'ADMIN') return true;
    if (user.role === 'MANAGER') {
      return user.projectIds.includes(s.project_id) && s.author_id !== user.id;
    }
    return false;
  };

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Universal Submissions & Reviews"
        description="Unified workflow across DRAFT, SUBMITTED, UNDER_REVIEW, APPROVED and REJECTED states with preserved review history."
        actions={
          <Dialog open={createOpen} onOpenChange={setCreateOpen}>
            <DialogTrigger asChild>
              <Button size="sm" disabled={projects.length === 0}>
                <FilePlus2 className="mr-2 h-4 w-4" /> New submission
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle>Create knowledge submission</DialogTitle>
                <DialogDescription>
                  Save as a draft or submit directly for Manager/Admin review.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Project</Label>
                    <Select value={projectId} onValueChange={setProjectId}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select project" />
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
                    <Label>Submission type</Label>
                    <Select
                      value={subType}
                      onValueChange={(v) => setSubType(v as SubmissionType)}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.entries(SUBMISSION_TYPE_LABELS)
                          .filter(([k]) => k !== 'document')
                          .map(([k, label]) => (
                            <SelectItem key={k} value={k}>
                              {label}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sub-title">Title</Label>
                  <Input
                    id="sub-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Weekly Helios Reliability Report"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sub-content">Content</Label>
                  <Textarea
                    id="sub-content"
                    rows={5}
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder="Enter report, update, transcript, decision rationale, problem or solution (min 10 chars)…"
                  />
                </div>
                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={submitting}
                    onClick={() => handleCreate('DRAFT')}
                  >
                    Save draft
                  </Button>
                  <Button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleCreate('SUBMITTED')}
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Submitting…
                      </>
                    ) : (
                      'Submit for review'
                    )}
                  </Button>
                </div>
              </div>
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

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Select value={filterStatus} onValueChange={setFilterStatus}>
          <SelectTrigger className="w-[190px]">
            <SelectValue placeholder="Filter status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All statuses</SelectItem>
            <SelectItem value="DRAFT">Draft</SelectItem>
            <SelectItem value="SUBMITTED">Submitted</SelectItem>
            <SelectItem value="UNDER_REVIEW">Under Review</SelectItem>
            <SelectItem value="APPROVED">Approved</SelectItem>
            <SelectItem value="REJECTED">Rejected</SelectItem>
          </SelectContent>
        </Select>

        <Button
          size="sm"
          variant={mineOnly ? 'default' : 'outline'}
          onClick={() => setMineOnly((v) => !v)}
        >
          My submissions only
        </Button>
      </div>

      <SectionCard
        title={`Submissions (${filtered.length})`}
        description="Complete submission lifecycle and preserved multi-version review history."
      >
        {loading ? (
          <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-primary" /> Loading submissions…
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={ClipboardCheck}
            title="No submissions match"
            description="Create a draft, submit an update, or clear your status filter."
          />
        ) : (
          <div className="space-y-4">
            {filtered.map((s) => {
              const badge = SUBMISSION_STATUS_META[s.status];
              const canEditOrResubmit =
                (s.author_id === user?.id || user?.role === 'ADMIN') &&
                ['DRAFT', 'REJECTED'].includes(s.status);
              const sortedReviews = [...(s.reviews ?? [])].sort((a, b) =>
                b.created_at.localeCompare(a.created_at)
              );

              return (
                <div
                  key={s.id}
                  className="rounded-lg border border-border bg-secondary/30 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="secondary" className="text-[10px]">
                          {s.projects?.name || 'Project'}
                        </Badge>
                        <Badge variant="outline" className="text-[10px]">
                          {SUBMISSION_TYPE_LABELS[s.type] ?? s.type}
                        </Badge>
                        <Badge variant="outline" className={`text-[10px] ${badge.badgeClass}`}>
                          {badge.label}
                        </Badge>
                        <Badge variant="outline" className="text-[10px] text-muted-foreground">
                          v{s.version}
                        </Badge>
                      </div>
                      <h3 className="text-sm font-semibold text-foreground">{s.title}</h3>
                      <p className="text-xs text-muted-foreground">
                        By {s.author?.full_name || s.author?.email} · Updated{' '}
                        {new Date(s.updated_at).toLocaleString()}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canReviewSubmission(s) && s.status === 'SUBMITTED' && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={reviewing}
                          onClick={() => handleReview(s, 'START_REVIEW', '')}
                        >
                          <Clock className="mr-1.5 h-3.5 w-3.5" /> Start review
                        </Button>
                      )}
                      {canReviewSubmission(s) && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setReviewTarget(s);
                            setReviewNotes('');
                          }}
                        >
                          Approve / Reject
                        </Button>
                      )}
                      {canEditOrResubmit && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditTarget(s);
                            setEditTitle(s.title);
                            setEditContent(s.content);
                            setResubmitComment('');
                          }}
                        >
                          <Pencil className="mr-1.5 h-3.5 w-3.5" />
                          {s.status === 'REJECTED' ? 'Revise & Resubmit' : 'Edit Draft'}
                        </Button>
                      )}
                      {(user?.role === 'ADMIN' ||
                        (s.author_id === user?.id && s.status === 'DRAFT')) && (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                          onClick={() => handleDeleteDraft(s.id)}
                          aria-label="Delete submission"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>

                  <p className="mt-3 text-sm leading-relaxed text-foreground/90 whitespace-pre-wrap">
                    {s.content}
                  </p>

                  {s.review_notes && (
                    <p className="mt-3 rounded border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
                      <strong>Latest review note:</strong> {s.review_notes}
                    </p>
                  )}

                  {sortedReviews.length > 0 && (
                    <div className="mt-3 border-t border-border/60 pt-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedHistory((prev) => ({
                            ...prev,
                            [s.id]: !prev[s.id],
                          }))
                        }
                        className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline"
                      >
                        <History className="h-3.5 w-3.5" />
                        {expandedHistory[s.id]
                          ? 'Hide review history'
                          : `View review history (${sortedReviews.length})`}
                      </button>

                      {expandedHistory[s.id] && (
                        <ul className="mt-2 space-y-2">
                          {sortedReviews.map((rev) => (
                            <li
                              key={rev.id}
                              className="rounded border border-border bg-card px-3 py-2 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-medium text-foreground">
                                  {rev.decision} (v{rev.submission_version}) ·{' '}
                                  {rev.from_status} → {rev.to_status}
                                </span>
                                <span className="text-[11px] text-muted-foreground">
                                  {rev.reviewer?.full_name || rev.reviewer?.email} ({rev.reviewer_role}) ·{' '}
                                  {new Date(rev.created_at).toLocaleString()}
                                </span>
                              </div>
                              {rev.comments && (
                                <p className="mt-1 text-muted-foreground">{rev.comments}</p>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      {/* Edit / Resubmit Dialog */}
      <Dialog open={!!editTarget} onOpenChange={(open) => !open && setEditTarget(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editTarget?.status === 'REJECTED' ? 'Revise & Resubmit' : 'Edit Draft'}
            </DialogTitle>
            <DialogDescription>
              {editTarget?.status === 'REJECTED'
                ? 'Resubmitting increments the submission version while preserving all previous review history.'
                : 'Update your draft or submit it for review.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Title</Label>
              <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Content</Label>
              <Textarea
                rows={5}
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
              />
            </div>
            {editTarget?.status === 'REJECTED' && (
              <div className="space-y-1.5">
                <Label>Correction summary (optional)</Label>
                <Input
                  value={resubmitComment}
                  onChange={(e) => setResubmitComment(e.target.value)}
                  placeholder="Describe what was corrected…"
                />
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={savingEdit}
                onClick={() => handleEditSave('DRAFT')}
              >
                Save as draft
              </Button>
              <Button
                type="button"
                disabled={savingEdit}
                onClick={() => handleEditSave('SUBMITTED')}
              >
                {savingEdit ? 'Saving…' : 'Submit for review'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Review Dialog */}
      <Dialog open={!!reviewTarget} onOpenChange={(open) => !open && setReviewTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Review submission (v{reviewTarget?.version})</DialogTitle>
            <DialogDescription>
              Approve or reject &ldquo;{reviewTarget?.title}&rdquo;. Rejections require a comment (minimum 5 characters).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="rev-notes">Review comments</Label>
              <Textarea
                id="rev-notes"
                rows={3}
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                placeholder="Required for rejections; optional for approvals…"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <Button
                variant="destructive"
                size="sm"
                disabled={reviewing || reviewNotes.trim().length < 5}
                onClick={() => reviewTarget && handleReview(reviewTarget, 'REJECTED', reviewNotes)}
              >
                <XCircle className="mr-1.5 h-4 w-4" /> Reject
              </Button>
              <Button
                size="sm"
                disabled={reviewing}
                onClick={() => reviewTarget && handleReview(reviewTarget, 'APPROVED', reviewNotes)}
              >
                <CheckCircle2 className="mr-1.5 h-4 w-4" /> Approve
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
