'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  KeyRound,
  Loader2,
  Lock,
  Server,
  Sparkles,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { SectionCard } from '@/components/layout/shared';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useAuth } from '@/components/providers/auth-provider';

interface IntegrationRow {
  id: string;
  name: string;
  description: string;
  icon: React.ElementType;
  status: 'connected' | 'not_configured' | 'planned';
  note: string;
}

const integrations: IntegrationRow[] = [
  {
    id: 'supabase',
    name: 'Supabase (Auth, RBAC & PostgreSQL)',
    description: 'Authenticates users, enforces Row Level Security, and stores memberships, projects, submissions and audit logs.',
    icon: Database,
    status: 'connected',
    note: 'Server-side RBAC enforced with service role key kept private',
  },
  {
    id: 'gemini',
    name: 'Gemini API (RAG, Embeddings & Extraction)',
    description: 'Powers PDF/DOCX/TXT structured knowledge extraction, pgvector embeddings, and grounded assistant responses.',
    icon: Sparkles,
    status: 'connected',
    note: 'Server-side only via GEMINI_API_KEY, never exposed to browser code',
  },
  {
    id: 'edge',
    name: 'Supabase Storage (documents bucket)',
    description: 'Stores uploaded documents privately with signed download URLs and PostgreSQL metadata.',
    icon: Server,
    status: 'connected',
    note: 'Private bucket with project-scoped RLS access policies',
  },
];

export default function SettingsPage() {
  const { user, refreshUser } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const canEditOrgSettings = isAdmin && !user?.isDemo;

  const [orgName, setOrgName] = useState('TRIVORA · Project Echo');
  const [alertsOn, setAlertsOn] = useState(true);
  const [weeklyDigest, setWeeklyDigest] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await fetch('/api/me/preferences', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (!active) return;
        if (data.organizationSettings?.org_name) {
          setOrgName(data.organizationSettings.org_name);
        }
        if (data.preferences) {
          setAlertsOn(Boolean(data.preferences.forgotten_alerts_enabled));
          setWeeklyDigest(Boolean(data.preferences.weekly_digest_enabled));
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg(null);

    try {
      const prefRes = await fetch('/api/me/preferences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          forgottenAlertsEnabled: alertsOn,
          weeklyDigestEnabled: weeklyDigest,
        }),
      });

      if (!prefRes.ok) {
        const err = await prefRes.json().catch(() => null);
        throw new Error(err?.error || 'Failed to save notification preferences.');
      }

      if (canEditOrgSettings) {
        const orgRes = await fetch('/api/admin/settings', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orgName }),
        });

        if (!orgRes.ok) {
          const err = await orgRes.json().catch(() => null);
          throw new Error(err?.error || 'Failed to update organization settings.');
        }
        await refreshUser();
      }

      setStatusMsg({
        type: 'success',
        text: canEditOrgSettings
          ? 'Organization settings and personal preferences saved.'
          : 'Personal notification preferences saved.',
      });
    } catch (err) {
      setStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Settings"
        description="Manage your notification preferences and, for administrators, organization-wide settings."
      />

      {statusMsg && (
        <Alert
          className={`mb-6 ${
            statusMsg.type === 'success'
              ? 'border-success/40 bg-success/10 text-success'
              : 'border-destructive/50 bg-destructive/10 text-destructive'
          }`}
        >
          {statusMsg.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4" />
          ) : (
            <AlertCircle className="h-4 w-4" />
          )}
          <AlertDescription className="text-xs">{statusMsg.text}</AlertDescription>
        </Alert>
      )}

      <div className="space-y-6">
        <SectionCard
          title="Organization"
          description={
            user?.isDemo
              ? 'Read-only in Demo Mode. Sensitive organization-wide changes are disabled.'
              : isAdmin
                ? 'Displayed across the workspace. Editable by administrators.'
                : 'Read-only for your role. Contact an administrator to update organization settings.'
          }
          action={
            !canEditOrgSettings && (
              <Badge variant="outline" className="gap-1 text-[10px] text-muted-foreground">
                <Lock className="h-3 w-3" /> {user?.isDemo ? 'Locked in Demo' : 'Admin only'}
              </Badge>
            )
          }
        >
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="org-name">Organization name</Label>
              <Input
                id="org-name"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                disabled={!canEditOrgSettings || loading || saving}
              />
            </div>
          </div>
        </SectionCard>

        <SectionCard title="Notifications" description="Personal delivery preferences stored per user.">
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium">Forgotten knowledge alerts</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Notify when a historical solution strongly matches a current issue.
                </p>
              </div>
              <Switch
                checked={alertsOn}
                onCheckedChange={setAlertsOn}
                disabled={loading || saving}
                aria-label="Toggle forgotten knowledge alerts"
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium">Weekly knowledge digest</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Email summary of new documents, decisions and discoveries.
                </p>
              </div>
              <Switch
                checked={weeklyDigest}
                onCheckedChange={setWeeklyDigest}
                disabled={loading || saving}
                aria-label="Toggle weekly digest"
              />
            </div>
          </div>
        </SectionCard>

        <SectionCard title="Integrations" description="Backend services and their current status.">
          <ul className="space-y-4">
            {integrations.map((it) => (
              <li key={it.id} className="flex items-start gap-3.5 rounded-lg border border-border bg-secondary/30 p-4">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                  <it.icon className="h-4 w-4 text-primary" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium">{it.name}</p>
                    <Badge
                      variant="outline"
                      className={
                        it.status === 'connected'
                          ? 'border-success/40 text-success text-[10px]'
                          : it.status === 'not_configured'
                            ? 'border-warning/40 text-warning text-[10px]'
                            : 'border-border text-muted-foreground text-[10px]'
                      }
                    >
                      {it.status === 'connected'
                        ? 'Connected'
                        : it.status === 'not_configured'
                          ? 'Not configured'
                          : 'Planned'}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{it.description}</p>
                  <p className="mt-1.5 flex items-center gap-1 text-[11px] text-muted-foreground/70">
                    <KeyRound className="h-3 w-3" /> {it.note}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </SectionCard>

        <div className="flex items-center gap-3">
          <Button size="sm" onClick={handleSave} disabled={loading || saving}>
            {saving ? (
              <>
                <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                Saving…
              </>
            ) : (
              'Save changes'
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
