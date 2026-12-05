'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Network,
  Plus,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState, SectionCard } from '@/components/layout/shared';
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
import { nodeTypeColor, type GraphNodeType } from '@/lib/demo-data';

interface GraphNode {
  id: string;
  label: string;
  type: GraphNodeType;
  detail: string;
  meta?: string;
  projectId?: string;
}

interface GraphLink {
  id?: string;
  source: string;
  target: string;
  label?: string;
}

interface ProjectOption {
  id: string;
  name: string;
}

interface ProblemOption {
  id: string;
  title: string;
  project_id: string;
}

const W = 960;
const H = 620;
const nodeRadius: Record<GraphNodeType, number> = {
  project: 26,
  employee: 18,
  document: 20,
  decision: 22,
  problem: 22,
  solution: 22,
  event: 18,
};

const legend: { type: GraphNodeType; label: string }[] = [
  { type: 'project', label: 'Project' },
  { type: 'employee', label: 'People' },
  { type: 'document', label: 'Document' },
  { type: 'decision', label: 'Decision' },
  { type: 'problem', label: 'Problem' },
  { type: 'solution', label: 'Solution' },
  { type: 'event', label: 'Event' },
];

function computeNodePositions(nodes: GraphNode[]): Record<string, { x: number; y: number }> {
  const result: Record<string, { x: number; y: number }> = {};
  const count = nodes.length;
  if (count === 0) return result;

  const projects = nodes.filter((n) => n.type === 'project');
  const others = nodes.filter((n) => n.type !== 'project');

  projects.forEach((n, idx) => {
    const angle = (idx / Math.max(1, projects.length)) * Math.PI * 2 - Math.PI / 2;
    const rx = projects.length === 1 ? 0 : 180;
    const ry = projects.length === 1 ? 0 : 110;
    result[n.id] = {
      x: Math.round(W / 2 + Math.cos(angle) * rx),
      y: Math.round(H / 2 + Math.sin(angle) * ry),
    };
  });

  others.forEach((n, idx) => {
    const ring = idx % 2 === 0 ? 1 : 0.72;
    const angle = (idx / Math.max(1, others.length)) * Math.PI * 2;
    result[n.id] = {
      x: Math.round(W / 2 + Math.cos(angle) * 380 * ring),
      y: Math.round(H / 2 + Math.sin(angle) * 235 * ring),
    };
  });

  return result;
}

export default function GraphPage() {
  const { user } = useAuth();
  const [nodes, setNodes] = useState<GraphNode[]>([]);
  const [links, setLinks] = useState<GraphLink[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [problems, setProblems] = useState<ProblemOption[]>([]);
  const [activeType, setActiveType] = useState<GraphNodeType | 'all'>('all');
  const [selected, setSelected] = useState<GraphNode | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create decision / problem / solution dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [entityKind, setEntityKind] = useState<'decision' | 'problem' | 'solution'>('decision');
  const [projectId, setProjectId] = useState('');
  const [problemId, setProblemId] = useState('NONE');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState<'low' | 'medium' | 'high' | 'critical'>('medium');
  const [saving, setSaving] = useState(false);

  const loadGraph = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [graphRes, projRes, knowledgeRes] = await Promise.all([
        fetch('/api/graph', { cache: 'no-store' }),
        fetch('/api/projects', { cache: 'no-store' }),
        fetch('/api/knowledge', { cache: 'no-store' }),
      ]);
      const graphData = await graphRes.json();
      const projData = await projRes.json();
      const knowData = await knowledgeRes.json();
      if (!graphRes.ok) throw new Error(graphData.error || 'Failed to load knowledge graph.');
      setNodes(graphData.nodes ?? []);
      setLinks(graphData.links ?? []);
      const projs: ProjectOption[] = projData.projects ?? [];
      setProjects(projs);
      if (!projectId && projs.length > 0) setProjectId(projs[0].id);
      setProblems(knowData.problems ?? []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load knowledge graph.');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (user) loadGraph();
  }, [user, loadGraph]);

  const positions = useMemo(() => computeNodePositions(nodes), [nodes]);
  const byId = useMemo(
    () => Object.fromEntries(nodes.map((n) => [n.id, n])) as Record<string, GraphNode>,
    [nodes]
  );

  const visible = new Set(
    nodes.filter((n) => activeType === 'all' || n.type === activeType).map((n) => n.id)
  );
  const visibleLinks = links.filter((l) => visible.has(l.source) && visible.has(l.target));

  const neighborsOf = (id: string) =>
    links
      .filter((l) => l.source === id || l.target === id)
      .map((l) => (l.source === id ? l.target : l.source))
      .filter((nid) => Boolean(byId[nid]));

  const selectedNeighbors = selected ? new Set(neighborsOf(selected.id)) : null;

  const handleCreateEntity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectId || !title.trim() || !description.trim()) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      let endpoint = '/api/knowledge/decisions';
      let payload: Record<string, unknown> = {
        projectId,
        title,
        rationale: description,
      };
      if (entityKind === 'problem') {
        endpoint = '/api/knowledge/problems';
        payload = { projectId, title, description, severity };
      } else if (entityKind === 'solution') {
        endpoint = '/api/knowledge/solutions';
        payload = {
          projectId,
          problemId: problemId === 'NONE' ? null : problemId,
          title,
          description,
        };
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save knowledge entity.');
      setTitle('');
      setDescription('');
      setCreateOpen(false);
      await loadGraph();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleVerifySolution = async (solutionId: string) => {
    setErrorMsg(null);
    try {
      const res = await fetch('/api/knowledge/solutions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: solutionId, verified: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to verify solution.');
      await loadGraph();
      setSelected((prev) => (prev ? { ...prev, meta: 'Verified' } : null));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Verify failed.');
    }
  };

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Knowledge Graph & Entities"
        description="Live organizational graph generated from PostgreSQL projects, documents, decisions, problems and solutions."
        actions={
          <Dialog open={createOpen} onOpenChange={setCreateOpen}>
            <DialogTrigger asChild>
              <Button size="sm" disabled={projects.length === 0}>
                <Plus className="mr-2 h-4 w-4" /> Add Decision / Problem / Solution
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle>Record structured knowledge entity</DialogTitle>
                <DialogDescription>
                  Creates the knowledge entity, links it into the Knowledge Graph, and routes it through the submission workflow.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleCreateEntity} className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Entity type</Label>
                    <Select
                      value={entityKind}
                      onValueChange={(v) =>
                        setEntityKind(v as 'decision' | 'problem' | 'solution')
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="decision">Decision</SelectItem>
                        <SelectItem value="problem">Problem</SelectItem>
                        <SelectItem value="solution">Solution</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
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
                </div>

                {entityKind === 'problem' && (
                  <div className="space-y-1.5">
                    <Label>Severity</Label>
                    <Select
                      value={severity}
                      onValueChange={(v) =>
                        setSeverity(v as 'low' | 'medium' | 'high' | 'critical')
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="low">Low</SelectItem>
                        <SelectItem value="medium">Medium</SelectItem>
                        <SelectItem value="high">High</SelectItem>
                        <SelectItem value="critical">Critical</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {entityKind === 'solution' && (
                  <div className="space-y-1.5">
                    <Label>Solves problem (optional)</Label>
                    <Select value={problemId} onValueChange={setProblemId}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="NONE">Standalone solution</SelectItem>
                        {problems
                          .filter((pr) => pr.project_id === projectId)
                          .map((pr) => (
                            <SelectItem key={pr.id} value={pr.id}>
                              {pr.title}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label>Title</Label>
                  <Input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Concise entity title"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>
                    {entityKind === 'decision' ? 'Decision rationale' : 'Description'}
                  </Label>
                  <Textarea
                    rows={4}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Minimum 10 characters…"
                    required
                  />
                </div>
                <Button type="submit" className="w-full" disabled={saving}>
                  {saving ? 'Saving…' : `Save ${entityKind}`}
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        }
      />

      {errorMsg && (
        <Alert variant="destructive" className="mb-5 border-destructive/50 bg-destructive/10">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="text-xs">{errorMsg}</AlertDescription>
        </Alert>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button
          onClick={() => setActiveType('all')}
          className={`rounded-full border px-3 py-1 text-xs transition-colors ${
            activeType === 'all'
              ? 'border-primary/50 bg-primary/10 text-primary'
              : 'border-border text-muted-foreground hover:text-foreground'
          }`}
        >
          All ({nodes.length})
        </button>
        {legend.map((l) => (
          <button
            key={l.type}
            onClick={() => setActiveType(l.type)}
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors ${
              activeType === l.type
                ? 'border-primary/50 bg-primary/10 text-primary'
                : 'border-border text-muted-foreground hover:text-foreground'
            }`}
          >
            <span
              className="h-2 w-2 rounded-full"
              style={{ background: nodeTypeColor[l.type] }}
            />
            {l.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <SectionCard
          title="Relationship map"
          description="Nodes are scoped to your authorized projects."
          className="xl:col-span-2"
          contentClassName="p-0"
        >
          {loading ? (
            <div className="flex items-center justify-center py-20 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-primary" /> Loading graph…
            </div>
          ) : nodes.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={Network}
                title="No graph entities yet"
                description="Add a decision, problem, solution, or upload a document to populate the Knowledge Graph."
              />
            </div>
          ) : (
            <div className="overflow-x-auto p-4">
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="mx-auto h-auto w-full min-w-[640px]"
                role="img"
                aria-label="Knowledge graph visualization"
              >
                {visibleLinks.map((l, i) => {
                  const a = positions[l.source];
                  const b = positions[l.target];
                  if (!a || !b) return null;
                  const dim =
                    selected && !(selected.id === l.source || selected.id === l.target);
                  return (
                    <g key={l.id ?? i}>
                      <line
                        x1={a.x}
                        y1={a.y}
                        x2={b.x}
                        y2={b.y}
                        stroke={dim ? 'hsl(223 28% 16%)' : 'hsl(186 90% 56% / 0.35)'}
                        strokeWidth={1.5}
                      />
                      {l.label && !dim && (
                        <text
                          x={(a.x + b.x) / 2}
                          y={(a.y + b.y) / 2 - 6}
                          textAnchor="middle"
                          fontSize={10}
                          fill="hsl(220 15% 55%)"
                        >
                          {l.label}
                        </text>
                      )}
                    </g>
                  );
                })}
                {nodes
                  .filter((n) => visible.has(n.id))
                  .map((n) => {
                    const p = positions[n.id];
                    if (!p) return null;
                    const r = nodeRadius[n.type];
                    const dim =
                      selectedNeighbors && !selectedNeighbors.has(n.id) && selected?.id !== n.id;
                    const isSelected = selected?.id === n.id;
                    return (
                      <g
                        key={n.id}
                        transform={`translate(${p.x},${p.y})`}
                        onClick={() => setSelected(isSelected ? null : n)}
                        className="cursor-pointer"
                        opacity={dim ? 0.35 : 1}
                      >
                        {isSelected && (
                          <circle r={r + 7} fill="none" stroke={nodeTypeColor[n.type]} strokeOpacity={0.5} />
                        )}
                        <circle
                          r={r}
                          fill="hsl(223 38% 10%)"
                          stroke={nodeTypeColor[n.type]}
                          strokeWidth={2}
                        />
                        <text
                          textAnchor="middle"
                          dy="0.35em"
                          fontSize={n.type === 'project' ? 13 : 11}
                          fontWeight={n.type === 'project' ? 600 : 400}
                          fill="hsl(220 25% 92%)"
                        >
                          {n.label.length > 16 ? n.label.slice(0, 15) + '…' : n.label}
                        </text>
                      </g>
                    );
                  })}
              </svg>
            </div>
          )}
        </SectionCard>

        <div className="space-y-6">
          <SectionCard
            title="Node details"
            description={selected ? 'Selected entity.' : 'Click a node to inspect it.'}
          >
            {selected ? (
              <div>
                <span
                  className="inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
                  style={{
                    color: nodeTypeColor[selected.type],
                    borderColor: `${nodeTypeColor[selected.type]}66`,
                    background: `${nodeTypeColor[selected.type]}14`,
                  }}
                >
                  {selected.meta ?? selected.type}
                </span>
                <h3 className="mt-3 text-base font-semibold text-foreground">{selected.label}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  {selected.detail}
                </p>

                {selected.type === 'solution' &&
                  selected.meta !== 'Verified' &&
                  (user?.role === 'ADMIN' || user?.role === 'MANAGER') && (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="mt-4"
                      onClick={() => handleVerifySolution(selected.id)}
                    >
                      <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" /> Verify solution
                    </Button>
                  )}

                <div className="mt-4">
                  <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Connected to
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {neighborsOf(selected.id).map((nid) => (
                      <li key={nid}>
                        <button
                          onClick={() => setSelected(byId[nid])}
                          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                        >
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ background: nodeTypeColor[byId[nid].type] }}
                          />
                          {byId[nid].label}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center py-8 text-center">
                <Network className="h-6 w-6 text-muted-foreground" />
                <p className="mt-2 text-sm text-muted-foreground">
                  Select a node to inspect its details and links.
                </p>
              </div>
            )}
          </SectionCard>

          <SectionCard title="Legend" description="Live entity counts in your graph.">
            <ul className="space-y-2">
              {legend.map((l) => (
                <li key={l.type} className="flex items-center gap-2.5 text-sm text-muted-foreground">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ background: nodeTypeColor[l.type] }}
                  />
                  {l.label}
                  <span className="ml-auto text-[11px]">
                    {nodes.filter((n) => n.type === l.type).length} nodes
                  </span>
                </li>
              ))}
            </ul>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
