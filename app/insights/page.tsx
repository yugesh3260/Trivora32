'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2, ShieldAlert } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  PolarAngleAxis,
  RadialBar,
  RadialBarChart,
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

interface InsightsData {
  stats: {
    totalDocuments: number;
    knowledgeRecords: number;
    indexingHealth: number;
    decisionsStored: number;
    totalSubmissions: number;
    approvedSubmissions: number;
    pendingSubmissions: number;
  };
  growthSeries: { month: string; documents: number; records: number }[];
  categoryBreakdown: { category: string; count: number }[];
  projectActivity: { project: string; contributions: number }[];
}

const PIE_COLORS = ['#22d3ee', '#a78bfa', '#4ade80', '#fbbf24', '#60a5fa', '#f87171'];

const chartTooltip = {
  contentStyle: {
    background: 'hsl(223 38% 10%)',
    border: '1px solid hsl(223 28% 20%)',
    borderRadius: 8,
    fontSize: 12,
  },
  labelStyle: { color: 'hsl(220 15% 62%)' },
} as const;

export default function InsightsPage() {
  const { user, loading: authLoading } = useAuth();
  const [data, setData] = useState<InsightsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user || user.role === 'EMPLOYEE') {
      setLoading(false);
      return;
    }
    let active = true;
    fetch('/api/insights', { cache: 'no-store' })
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

  if (!authLoading && user && user.role === 'EMPLOYEE') {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-destructive/40 bg-destructive/10">
          <ShieldAlert className="h-6 w-6 text-destructive" />
        </div>
        <h1 className="mt-4 text-xl font-semibold text-foreground">
          Analytics Restricted
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Organizational and team analytics are restricted to Managers and Administrators.
        </p>
        <Button asChild size="sm" className="mt-5">
          <Link href="/">Return to Overview</Link>
        </Button>
      </div>
    );
  }

  const s = data?.stats ?? {
    totalDocuments: 0,
    knowledgeRecords: 0,
    indexingHealth: 100,
    decisionsStored: 0,
    totalSubmissions: 0,
    approvedSubmissions: 0,
    pendingSubmissions: 0,
  };

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Insights & Analytics"
        description="Live organizational knowledge metrics computed from PostgreSQL records."
        actions={
          user && (
            <Badge variant="outline" className="border-primary/40 text-primary">
              {user.role === 'ADMIN' ? 'Organization-wide scope' : 'Assigned team scope'}
            </Badge>
          )
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Documents" value={loading ? '—' : s.totalDocuments} icon="document" />
        <StatCard label="Knowledge records" value={loading ? '—' : s.knowledgeRecords.toLocaleString()} icon="records" />
        <StatCard label="Indexing health" value={loading ? '—' : `${s.indexingHealth}%`} icon="search" />
        <StatCard label="Decisions stored" value={loading ? '—' : s.decisionsStored} icon="decision" />
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-sm text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-primary" /> Computing analytics…
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
          <SectionCard title="Knowledge growth" description="Documents vs. knowledge records (6 months).">
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data?.growthSeries ?? []} margin={{ left: -16, right: 8, top: 8 }}>
                  <CartesianGrid stroke="hsl(223 28% 16%)" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="month" stroke="hsl(220 15% 45%)" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="hsl(220 15% 45%)" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip {...chartTooltip} cursor={{ fill: 'hsl(223 30% 13%)' }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="documents" name="Documents" fill="#22d3ee" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="records" name="Knowledge records" fill="#a78bfa" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </SectionCard>

          <SectionCard title="Library composition" description="Uploaded documents by category.">
            <div className="h-64">
              {(data?.categoryBreakdown ?? []).length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                  No documents categorized yet.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={data?.categoryBreakdown ?? []}
                      dataKey="count"
                      nameKey="category"
                      innerRadius={55}
                      outerRadius={90}
                      paddingAngle={2}
                      strokeWidth={0}
                    >
                      {(data?.categoryBreakdown ?? []).map((_, i) => (
                        <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip {...chartTooltip} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>
          </SectionCard>

          <SectionCard title="Project contributions" description="Submissions recorded per project.">
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data?.projectActivity ?? []} layout="vertical" margin={{ left: 24, right: 16 }}>
                  <CartesianGrid stroke="hsl(223 28% 16%)" strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" stroke="hsl(220 15% 45%)" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis
                    type="category"
                    dataKey="project"
                    width={100}
                    stroke="hsl(220 15% 62%)"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip {...chartTooltip} cursor={{ fill: 'hsl(223 30% 13%)' }} />
                  <Bar dataKey="contributions" name="Submissions" fill="#4ade80" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </SectionCard>

          <SectionCard title="Memory coverage" description="Share of uploaded documents indexed.">
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <RadialBarChart
                  data={[{ name: 'Indexed', value: s.indexingHealth, fill: '#22d3ee' }]}
                  innerRadius="70%"
                  outerRadius="100%"
                  startAngle={210}
                  endAngle={-30}
                >
                  <PolarAngleAxis type="number" domain={[0, 100]} tick={false} />
                  <RadialBar dataKey="value" cornerRadius={8} background={{ fill: 'hsl(223 30% 12%)' }} />
                </RadialBarChart>
              </ResponsiveContainer>
            </div>
            <p className="-mt-14 text-center text-sm text-muted-foreground">
              <span className="text-2xl font-semibold text-foreground">{s.indexingHealth}%</span>
              <br />
              of documents are query-ready ({s.approvedSubmissions} approved / {s.pendingSubmissions} pending review)
            </p>
          </SectionCard>
        </div>
      )}
    </div>
  );
}
