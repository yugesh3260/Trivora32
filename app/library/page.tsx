'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Download,
  FileText,
  Filter,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState, SectionCard, StatusBadge } from '@/components/layout/shared';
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
  DOCUMENT_CATEGORIES,
  SUBMISSION_STATUS_META,
  type DocumentCategory,
  type SubmissionStatus,
} from '@/lib/auth/rbac';
import type { ProcessingStatus } from '@/lib/demo-data';

interface ProjectOption {
  id: string;
  name: string;
}

interface DocumentRow {
  id: string;
  project_id: string;
  author_id: string;
  submission_id: string | null;
  title: string;
  category: DocumentCategory;
  summary: string;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  processing_status: ProcessingStatus;
  processing_error?: string | null;
  extracted_entities?: {
    organizations?: string[];
    projects?: string[];
    people?: string[];
    teams?: string[];
    decisions?: { title: string; reasoning: string }[];
    problems?: { title: string }[];
    solutions?: { title: string }[];
  } | null;
  knowledge_record_count: number;
  created_at: string;
  projects: { id: string; name: string } | null;
  author: { id: string; full_name: string; email: string } | null;
  submission: { id: string; status: SubmissionStatus; version: number; review_notes: string | null } | null;
}

interface ChunkRow {
  id: string;
  chunk_index: number;
  title: string;
  content: string;
  page_number?: number | null;
  section_ref?: string | null;
  record_type: string;
  created_at: string;
}

export default function LibraryPage() {
  const { user } = useAuth();
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Filters
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('All');
  const [projectFilter, setProjectFilter] = useState<string>('ALL');

  // Upload form state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadProjectId, setUploadProjectId] = useState('');
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadCategory, setUploadCategory] = useState<DocumentCategory>('Project Report');
  const [uploadSummary, setUploadSummary] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  // Detail & edit modal
  const [selected, setSelected] = useState<DocumentRow | null>(null);
  const [chunks, setChunks] = useState<ChunkRow[]>([]);
  const [loadingChunks, setLoadingChunks] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState<DocumentCategory>('Project Report');
  const [editSummary, setEditSummary] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Add knowledge chunk form
  const [chunkTitle, setChunkTitle] = useState('');
  const [chunkContent, setChunkContent] = useState('');
  const [addingChunk, setAddingChunk] = useState(false);

  // Manual text / meeting transcript ingestion modal
  const [textOpen, setTextOpen] = useState(false);
  const [textSourceType, setTextSourceType] = useState<'meeting_transcript' | 'report' | 'manual_text'>('meeting_transcript');
  const [textTitle, setTextTitle] = useState('');
  const [textContent, setTextContent] = useState('');
  const [ingestingText, setIngestingText] = useState(false);
  const [reprocessing, setReprocessing] = useState(false);

  const loadLibrary = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [docsRes, projRes] = await Promise.all([
        fetch('/api/documents', { cache: 'no-store' }),
        fetch('/api/projects', { cache: 'no-store' }),
      ]);
      const docsData = await docsRes.json();
      const projData = await projRes.json();
      if (!docsRes.ok) throw new Error(docsData.error || 'Failed to load documents.');
      setDocuments(docsData.documents ?? []);
      const projs: ProjectOption[] = projData.projects ?? [];
      setProjects(projs);
      if (!uploadProjectId && projs.length > 0) {
        setUploadProjectId(projs[0].id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load library.');
    } finally {
      setLoading(false);
    }
  }, [uploadProjectId]);

  useEffect(() => {
    if (user) loadLibrary();
  }, [user, loadLibrary]);

  const openDocument = async (doc: DocumentRow) => {
    setSelected(doc);
    setEditing(false);
    setEditTitle(doc.title);
    setEditCategory(doc.category);
    setEditSummary(doc.summary);
    setLoadingChunks(true);
    try {
      const res = await fetch(`/api/documents/${doc.id}`, { cache: 'no-store' });
      const data = await res.json();
      if (res.ok) {
        setChunks(data.chunks ?? []);
      }
    } finally {
      setLoadingChunks(false);
    }
  };

  const handleUpload = async (submissionStatus: 'DRAFT' | 'SUBMITTED') => {
    if (!uploadFile || !uploadProjectId || !uploadTitle.trim()) {
      setErrorMsg('Project, title, and file are required to upload.');
      return;
    }
    setUploading(true);
    setErrorMsg(null);
    try {
      const fd = new FormData();
      fd.append('file', uploadFile);
      fd.append('projectId', uploadProjectId);
      fd.append('title', uploadTitle.trim());
      fd.append('category', uploadCategory);
      fd.append('summary', uploadSummary.trim());
      fd.append('submissionStatus', submissionStatus);

      const res = await fetch('/api/documents/upload', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed.');

      setUploadTitle('');
      setUploadSummary('');
      setUploadFile(null);
      setUploadOpen(false);
      await loadLibrary();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Document upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (docId: string) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/documents/${docId}/download`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to download document.');
      window.open(data.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setSavingEdit(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/documents/${selected.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: editTitle,
          category: editCategory,
          summary: editSummary,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update document.');
      setEditing(false);
      await loadLibrary();
      setSelected((prev) =>
        prev
          ? { ...prev, title: editTitle, category: editCategory, summary: editSummary }
          : null
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (docId: string) => {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/documents/${docId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to delete document.');
      setSelected(null);
      await loadLibrary();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleAddChunk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !chunkTitle.trim() || !chunkContent.trim()) return;
    setAddingChunk(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/documents/${selected.id}/chunks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: chunkTitle,
          content: chunkContent,
          recordType: 'insight',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add knowledge record.');
      setChunkTitle('');
      setChunkContent('');
      setChunks((prev) => [...prev, data.chunk]);
      await loadLibrary();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Knowledge record creation failed.');
    } finally {
      setAddingChunk(false);
    }
  };

  const handleIngestText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadProjectId || !textTitle.trim() || !textContent.trim()) return;
    setIngestingText(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/knowledge/ingest-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: uploadProjectId,
          sourceType: textSourceType,
          title: textTitle,
          content: textContent,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to ingest text.');
      if (data.ingestion?.status === 'failed') {
        throw new Error(data.ingestion.error || 'AI ingestion failed.');
      }
      setTextTitle('');
      setTextContent('');
      setTextOpen(false);
      await loadLibrary();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Text ingestion failed.');
    } finally {
      setIngestingText(false);
    }
  };

  const handleReprocess = async (docId: string) => {
    setReprocessing(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/documents/${docId}/ingest`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Re-processing failed.');
      if (data.ingestion?.status === 'failed') {
        throw new Error(data.ingestion.error || 'AI ingestion failed.');
      }
      await loadLibrary();
      if (selected) await openDocument(selected);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Re-processing failed.');
    } finally {
      setReprocessing(false);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return documents.filter((d) => {
      if (category !== 'All' && d.category !== category) return false;
      if (projectFilter !== 'ALL' && d.project_id !== projectFilter) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.original_filename.toLowerCase().includes(q) ||
        (d.author?.full_name || '').toLowerCase().includes(q) ||
        d.summary.toLowerCase().includes(q)
      );
    });
  }, [documents, query, category, projectFilter]);

  const canModifySelected = (doc: DocumentRow) =>
    user?.role === 'ADMIN' ||
    (user?.role === 'MANAGER' && user.projectIds.includes(doc.project_id)) ||
    doc.author_id === user?.id;

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Knowledge Library"
        description="Upload, store, search and manage authorized organizational documents in Supabase Storage."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Dialog open={textOpen} onOpenChange={setTextOpen}>
              <DialogTrigger asChild>
                <Button size="sm" variant="outline" disabled={projects.length === 0}>
                  <Sparkles className="mr-2 h-4 w-4" /> Ingest text / transcript
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-lg">
                <DialogHeader>
                  <DialogTitle>Ingest transcript or manual text</DialogTitle>
                  <DialogDescription>
                    Chunks text, extracts entities/decisions, and indexes embeddings in pgvector.
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleIngestText} className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Project</Label>
                      <Select value={uploadProjectId} onValueChange={setUploadProjectId}>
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
                      <Label>Source type</Label>
                      <Select
                        value={textSourceType}
                        onValueChange={(v) =>
                          setTextSourceType(v as 'meeting_transcript' | 'report' | 'manual_text')
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="meeting_transcript">Meeting Transcript</SelectItem>
                          <SelectItem value="report">Project Report</SelectItem>
                          <SelectItem value="manual_text">Manual Text</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Title</Label>
                    <Input
                      value={textTitle}
                      onChange={(e) => setTextTitle(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Content</Label>
                    <Textarea
                      rows={6}
                      value={textContent}
                      onChange={(e) => setTextContent(e.target.value)}
                      placeholder="Paste meeting transcript, report, or technical notes…"
                      required
                    />
                  </div>
                  <Button type="submit" className="w-full" disabled={ingestingText}>
                    {ingestingText ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Indexing with Gemini…
                      </>
                    ) : (
                      'Index & submit'
                    )}
                  </Button>
                </form>
              </DialogContent>
            </Dialog>

            <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
              <DialogTrigger asChild>
                <Button size="sm" disabled={projects.length === 0}>
                  <Plus className="mr-2 h-4 w-4" /> Upload document
                </Button>
              </DialogTrigger>
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle>Upload to Knowledge Library</DialogTitle>
                <DialogDescription>
                  Files are stored in private Supabase Storage with metadata and review tracking in PostgreSQL.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Project</Label>
                    <Select value={uploadProjectId} onValueChange={setUploadProjectId}>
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
                    <Label>Category</Label>
                    <Select
                      value={uploadCategory}
                      onValueChange={(v) => setUploadCategory(v as DocumentCategory)}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {DOCUMENT_CATEGORIES.map((c) => (
                          <SelectItem key={c} value={c}>
                            {c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="doc-title">Document title</Label>
                  <Input
                    id="doc-title"
                    value={uploadTitle}
                    onChange={(e) => setUploadTitle(e.target.value)}
                    placeholder="e.g. Atlas Q4 Service Mesh Design"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="doc-summary">Summary</Label>
                  <Textarea
                    id="doc-summary"
                    rows={3}
                    value={uploadSummary}
                    onChange={(e) => setUploadSummary(e.target.value)}
                    placeholder="Brief description of key findings or decisions…"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="doc-file">File (PDF, DOCX, TXT, MD, CSV, JSON · max 25 MB)</Label>
                  <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border px-4 py-5 text-center">
                    <UploadCloud className="h-6 w-6 text-primary" />
                    <Input
                      id="doc-file"
                      type="file"
                      accept=".pdf,.docx,.txt,.md,.csv,.json"
                      className="mt-3 cursor-pointer text-xs"
                      onChange={(e) => {
                        const f = e.target.files?.[0] ?? null;
                        setUploadFile(f);
                        if (f && !uploadTitle.trim()) {
                          setUploadTitle(f.name.replace(/\.[^.]+$/, ''));
                        }
                      }}
                    />
                    {uploadFile && (
                      <p className="mt-2 text-xs text-muted-foreground">
                        Selected: {uploadFile.name} ({(uploadFile.size / 1024).toFixed(1)} KB)
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={uploading || !uploadFile}
                    onClick={() => handleUpload('DRAFT')}
                  >
                    Save as draft
                  </Button>
                  <Button
                    type="button"
                    disabled={uploading || !uploadFile}
                    onClick={() => handleUpload('SUBMITTED')}
                  >
                    {uploading ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Uploading…
                      </>
                    ) : (
                      'Upload & submit'
                    )}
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

      <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search documents, filenames, authors…"
            className="pl-9"
          />
        </div>
        <div className="flex items-center gap-2">
          <Filter className="h-4 w-4 text-muted-foreground" />
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className="w-[190px]">
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">All</SelectItem>
              {DOCUMENT_CATEGORIES.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={projectFilter} onValueChange={setProjectFilter}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder="Project" />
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
        </div>
      </div>

      <SectionCard
        title={`Documents (${filtered.length})`}
        description="Click any row to inspect metadata, download from private storage, or manage knowledge records."
        contentClassName="p-0"
      >
        {loading ? (
          <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-primary" /> Loading documents…
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={FileText}
              title="No documents found"
              description="Upload your first document or adjust your search and project filters."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                  <th className="px-5 py-3 font-medium">Document</th>
                  <th className="px-4 py-3 font-medium">Project</th>
                  <th className="px-4 py-3 font-medium">Owner</th>
                  <th className="px-4 py-3 font-medium">Review Status</th>
                  <th className="px-4 py-3 font-medium">Processing</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((d) => {
                  const subStatus = d.submission?.status;
                  return (
                    <tr
                      key={d.id}
                      onClick={() => openDocument(d)}
                      className="cursor-pointer border-b border-border/60 transition-colors last:border-0 hover:bg-secondary/50"
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-start gap-3">
                          <FileText className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                          <div>
                            <p className="font-medium text-foreground">{d.title}</p>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {d.category} · {d.original_filename} · {(d.size_bytes / 1024).toFixed(1)} KB
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <Badge variant="secondary" className="text-[11px]">
                          {d.projects?.name || 'Project'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-muted-foreground">
                        {d.author?.full_name || d.author?.email}
                      </td>
                      <td className="px-4 py-3.5">
                        {subStatus ? (
                          <Badge
                            variant="outline"
                            className={`text-[10px] ${SUBMISSION_STATUS_META[subStatus].badgeClass}`}
                          >
                            {SUBMISSION_STATUS_META[subStatus].label}
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={d.processing_status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <Dialog open={!!selected} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle>{selected.title}</DialogTitle>
                <DialogDescription>
                  {selected.category} · {selected.original_filename} ·{' '}
                  {(selected.size_bytes / 1024).toFixed(1)} KB
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={selected.processing_status} />
                  {selected.submission && (
                    <Badge
                      variant="outline"
                      className={`text-[10px] ${SUBMISSION_STATUS_META[selected.submission.status].badgeClass}`}
                    >
                      {SUBMISSION_STATUS_META[selected.submission.status].label} (v{selected.submission.version})
                    </Badge>
                  )}
                  <Badge variant="secondary" className="text-[11px]">
                    {selected.projects?.name}
                  </Badge>

                  <div className="ml-auto flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={reprocessing}
                      onClick={() => handleReprocess(selected.id)}
                    >
                      <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${reprocessing ? 'animate-spin' : ''}`} />
                      {reprocessing ? 'Indexing…' : 'Re-index AI'}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleDownload(selected.id)}
                    >
                      <Download className="mr-1.5 h-3.5 w-3.5" /> Download
                    </Button>
                    {canModifySelected(selected) && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditing((v) => !v)}
                      >
                        <Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit
                      </Button>
                    )}
                    {(user?.role === 'ADMIN' || selected.author_id === user?.id) && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        onClick={() => handleDelete(selected.id)}
                      >
                        <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Delete
                      </Button>
                    )}
                  </div>
                </div>

                {editing ? (
                  <form onSubmit={handleSaveEdit} className="space-y-3 rounded-lg border border-border p-4">
                    <div className="space-y-1">
                      <Label>Title</Label>
                      <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <Label>Category</Label>
                      <Select
                        value={editCategory}
                        onValueChange={(v) => setEditCategory(v as DocumentCategory)}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {DOCUMENT_CATEGORIES.map((c) => (
                            <SelectItem key={c} value={c}>
                              {c}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label>Summary</Label>
                      <Textarea
                        rows={3}
                        value={editSummary}
                        onChange={(e) => setEditSummary(e.target.value)}
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>
                        Cancel
                      </Button>
                      <Button type="submit" size="sm" disabled={savingEdit}>
                        {savingEdit ? 'Saving…' : 'Save changes'}
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      Summary
                    </p>
                    <p className="mt-1 text-sm leading-relaxed text-foreground">
                      {selected.summary || 'No summary provided.'}
                    </p>
                  </div>
                )}

                {selected.processing_error && (
                  <Alert variant="destructive" className="border-destructive/50 bg-destructive/10">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription className="text-xs">
                      Processing error: {selected.processing_error}
                    </AlertDescription>
                  </Alert>
                )}

                {selected.extracted_entities &&
                  ((selected.extracted_entities.people?.length ?? 0) > 0 ||
                    (selected.extracted_entities.teams?.length ?? 0) > 0) && (
                    <div className="flex flex-wrap gap-1.5">
                      {(selected.extracted_entities.people ?? []).map((person) => (
                        <Badge key={person} variant="outline" className="text-[10px]">
                          Person: {person}
                        </Badge>
                      ))}
                      {(selected.extracted_entities.teams ?? []).map((team) => (
                        <Badge key={team} variant="outline" className="text-[10px] border-primary/40 text-primary">
                          Team: {team}
                        </Badge>
                      ))}
                    </div>
                  )}

                <div className="space-y-3 border-t border-border pt-4">
                  <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Knowledge records ({chunks.length})
                  </p>
                  {loadingChunks ? (
                    <p className="text-xs text-muted-foreground">Loading knowledge records…</p>
                  ) : chunks.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No knowledge chunks extracted yet. Add a structured knowledge record below.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {chunks.map((c) => (
                        <li
                          key={c.id}
                          className="rounded-lg border border-border bg-secondary/30 p-3 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-medium text-foreground">{c.title}</p>
                            {(c.page_number || c.section_ref) && (
                              <Badge variant="outline" className="text-[10px]">
                                {c.page_number ? `Page ${c.page_number}` : c.section_ref}
                              </Badge>
                            )}
                          </div>
                          <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{c.content}</p>
                        </li>
                      ))}
                    </ul>
                  )}

                  <form onSubmit={handleAddChunk} className="space-y-2 rounded-lg border border-border bg-card p-3">
                    <p className="text-xs font-medium text-foreground">Add knowledge record</p>
                    <Input
                      value={chunkTitle}
                      onChange={(e) => setChunkTitle(e.target.value)}
                      placeholder="Record title (e.g. Key Architectural Takeaway)"
                      className="h-8 text-xs"
                    />
                    <Textarea
                      rows={2}
                      value={chunkContent}
                      onChange={(e) => setChunkContent(e.target.value)}
                      placeholder="Concise knowledge fact, policy rule, or technical insight…"
                      className="text-xs"
                    />
                    <Button type="submit" size="sm" variant="secondary" disabled={addingChunk}>
                      {addingChunk ? 'Saving…' : 'Save knowledge record'}
                    </Button>
                  </form>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
