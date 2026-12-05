'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  ArrowUpRight,
  BrainCircuit,
  ClipboardCheck,
  FileText,
  FolderKanban,
  HelpCircle,
  Library,
  Loader2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PageHeader } from '@/components/layout/page-header';
import { SectionCard, StatCard } from '@/components/layout/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/components/providers/auth-provider';
import { ROLE_META } from '@/lib/auth/rbac';

interface DashboardData {
  stats: {
    totalDocuments: number;
    documentsThisWeek: number;
    knowledgeRecords: number;
    activeProjects: number;
    decisionsStored: number;
    forgottenDiscoveries: number;
  };
  growthSeries: { month: string; documents: number; records: number }[];
  recentDocuments: {
    id: string;
    title: string;
    category: string;
    created_at: string;
    projects: { name?: string } | null;
    author: { full_name?: string } | null;
  }[];
  recentActivity: {
    id: string;
    kind: string;
    title: string;
    detail: string;
    at: string;
  }[];
  recommendations: {
    id: string;
    current_issue: string;
    historical_source: string;
    recommendation: string;
    similarity: number;
    projects: { name?: string } | null;
  }[];
}

const activityIcon: Record<string, React.ElementType> = {
  query: BrainCircuit,
  discovery: HelpCircle,
  indexing: FileText,
  recommendation: Library,
};

const chartTooltip = {
  contentStyle: {
    background: 'hsl(223 38% 10%)',
    border: '1px solid hsl(223 28% 20%)',
    borderRadius: 8,
    fontSize: 12,
  },
  labelStyle: { color: 'hsl(220 15% 62%)' },
} as const;

export default function OverviewPage() {
  const { user } = useAuth();
  const roleMeta = user ? ROLE_META[user.role] : null;
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    let active = true;
    fetch('/api/dashboard', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) setData(d);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user]);

  const s = data?.stats ?? {
    totalDocuments: 0,
    documentsThisWeek: 0,
    knowledgeRecords: 0,
    activeProjects: 0,
    decisionsStored: 0,
    forgottenDiscoveries: 0,
  };

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Overview"
        description="Live organizational memory metrics scoped to your role and assigned projects."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link href="/submissions">
                <ClipboardCheck className="mr-2 h-4 w-4" />
                {user?.role === 'EMPLOYEE' ? 'New submission' : 'Review queue'}
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/library">
                <FileText className="mr-2 h-4 w-4" /> Upload document
              </Link>
            </Button>
          </div>
        }
      />

      {user && roleMeta && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card px-5 py-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-foreground">
                Welcome back, {user.fullName}
              </p>
              <Badge variant="outline" className={roleMeta.badgeClass}>
                {roleMeta.label}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">{roleMeta.description}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {user.role === 'ADMIN' && (
              <Button size="sm" variant="secondary" asChild>
                <Link href="/admin">
                  <ShieldCheck className="mr-1.5 h-3.5 w-3.5" /> Admin &amp; Audit
                </Link>
              </Button>
            )}
            <Button size="sm" variant="secondary" asChild>
              <Link href="/projects">
                <FolderKanban className="mr-1.5 h-3.5 w-3.5" />
                {user.role === 'ADMIN' ? 'All Projects' : `Projects (${user.projectIds.length})`}
              </Link>
            </Button>
            {user.role === 'EMPLOYEE' && (
              <Button size="sm" variant="secondary" asChild>
                <Link href="/assistant">
                  <Sparkles className="mr-1.5 h-3.5 w-3.5" /> AI Assistant
                </Link>
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          label="Total documents"
          value={loading ? '—' : s.totalDocuments}
          delta={s.documentsThisWeek > 0 ? `${s.documentsThisWeek} this week` : undefined}
          icon="document"
        />
        <StatCard
          label="Knowledge records"
          value={loading ? '—' : s.knowledgeRecords.toLocaleString()}
          icon="records"
        />
        <StatCard
          label="Active projects"
          value={loading ? '—' : s.activeProjects}
          icon="project"
        />
        <StatCard
          label="Decisions stored"
          value={loading ? '—' : s.decisionsStored}
          icon="decision"
        />
        <StatCard
          label="Open discoveries"
          value={loading ? '—' : s.forgottenDiscoveries}
          icon="discovery"
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
        <SectionCard
          title="Knowledge growth"
          description="Authorized documents and knowledge records over the last 6 months."
          className="xl:col-span-2"
        >
          <div className="h-72">
            {loading ? (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-primary" /> Loading chart…
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data?.growthSeries ?? []} margin={{ left: -12, right: 8, top: 8 }}>
                  <defs>
                    <linearGradient id="docs" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#22d3ee" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="#22d3ee" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="recs" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#a78bfa" stopOpacity={0.3} />
                      <stop offset="100%" stopColor="#a78bfa" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="hsl(223 28% 16%)" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="month" stroke="hsl(220 15% 45%)" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="hsl(220 15% 45%)" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip {...chartTooltip} />
                  <Area type="monotone" dataKey="documents" name="Documents" stroke="#22d3ee" fill="url(#docs)" strokeWidth={2} />
                  <Area type="monotone" dataKey="records" name="Knowledge records" stroke="#a78bfa" fill="url(#recs)" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </SectionCard>

        <SectionCard
          title="Recent submission activity"
          description="Live submission and indexing events."
          action={
            <Badge variant="outline" className="text-[10px] border-success/40 text-success">
              Live
            </Badge>
          }
        >
          {(data?.recentActivity ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground">No submission events recorded yet.</p>
          ) : (
            <ul className="space-y-4">
              {data!.recentActivity.slice(0, 5).map((item) => {
                const Icon = activityIcon[item.kind] ?? FileText;
                return (
                  <li key={item.id} className="flex gap-3">
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-secondary">
                      <Icon className="h-3.5 w-3.5 text-primary" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{item.title}</p>
                      <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                        {item.detail}
                      </p>
                      <p className="mt-1 text-[11px] text-muted-foreground/70">
                        {new Date(item.at).toLocaleString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
        <SectionCard
          title="Recent uploads"
          description="Latest documents stored in Supabase Storage."
          className="xl:col-span-2"
          action={
            <Button variant="ghost" size="sm" asChild>
              <Link href="/library">
                View all <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
              </Link>
            </Button>
          }
          contentClassName="p-0"
        >
          {(data?.recentDocuments ?? []).length === 0 ? (
            <p className="p-5 text-xs text-muted-foreground">
              No documents uploaded yet. Visit Knowledge Library to upload your first file.
            </p>
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {data!.recentDocuments.map((d) => (
                  <tr key={d.id} className="border-b border-border/60 last:border-0">
                    <td className="py-3 pl-5 pr-3">
                      <p className="font-medium text-foreground">{d.title}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {d.category} · {d.projects?.name ?? 'Project'}
                      </p>
                    </td>
                    <td className="py-3 pr-3 text-right text-xs text-muted-foreground">
                      {d.author?.full_name ?? 'Member'}
                    </td>
                    <td className="py-3 pr-5 text-right text-xs text-muted-foreground whitespace-nowrap">
                      {new Date(d.created_at).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </SectionCard>

        <SectionCard
          title="Important historical recommendations"
          description="Active matches from Forgotten Knowledge Discovery."
          action={
            <Button variant="ghost" size="sm" asChild>
              <Link href="/discovery">
                <Activity className="mr-1 h-3.5 w-3.5" /> Review
              </Link>
            </Button>
          }
        >
          {(data?.recommendations ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No discovery alerts recorded yet.
            </p>
          ) : (
            <ul className="space-y-4">
              {data!.recommendations.map((rec) => (
                <li key={rec.id} className="rounded-lg border border-border bg-secondary/40 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-medium leading-snug text-foreground">
                      {rec.historical_source}
                    </p>
                    <Badge variant="outline" className="shrink-0 border-accent/40 text-accent text-[10px]">
                      {rec.similarity}% match
                    </Badge>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    {rec.recommendation}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
