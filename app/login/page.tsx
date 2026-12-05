'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  AlertCircle,
  ArrowRight,
  BrainCircuit,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  User,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  createSupabaseBrowserClient,
  isSupabaseConfigured,
} from '@/lib/supabase/client';
import { sanitizeRedirectPath, type AppRole } from '@/lib/auth/rbac';
import { useAuth } from '@/components/providers/auth-provider';

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid work email address.'),
  password: z.string().min(6, 'Password must be at least 6 characters.'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

const REASON_MESSAGES: Record<string, string> = {
  session_expired: 'Your session expired. Please sign in again to continue.',
  account_inactive:
    'Your account is inactive or lacks an active organization membership. Contact an administrator.',
  not_configured:
    'Supabase credentials are not configured. Use Quick Demo Access below to explore with demo organization data, or add .env.local for live Supabase Auth.',
  password_reset: 'Password updated successfully. Sign in with your new password.',
};

const DEMO_ROLE_CARDS: {
  role: AppRole;
  title: string;
  description: string;
  actionLabel: string;
  icon: React.ElementType;
  accentClass: string;
}[] = [
  {
    role: 'ADMIN',
    title: 'ADMIN',
    description: 'Full organizational administration.',
    actionLabel: 'Enter Admin Demo',
    icon: ShieldCheck,
    accentClass: 'border-primary/30 hover:border-primary/60 text-primary',
  },
  {
    role: 'MANAGER',
    title: 'MANAGER',
    description: 'Team and project management.',
    actionLabel: 'Enter Manager Demo',
    icon: Users,
    accentClass: 'border-accent/30 hover:border-accent/60 text-accent',
  },
  {
    role: 'EMPLOYEE',
    title: 'EMPLOYEE',
    description: 'Employee workspace and knowledge contributions.',
    actionLabel: 'Enter Employee Demo',
    icon: User,
    accentClass: 'border-success/30 hover:border-success/60 text-success',
  },
];

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { refreshUser } = useAuth();
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [demoLoadingRole, setDemoLoadingRole] = useState<AppRole | null>(null);

  const reason = searchParams.get('reason');
  const redirectTo = sanitizeRedirectPath(searchParams.get('redirectTo'));
  const configured = isSupabaseConfigured();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const busy = isSubmitting || demoLoadingRole !== null;

  const onSubmit = async (values: LoginFormValues) => {
    if (busy) return;
    setAuthError(null);

    if (!configured) {
      setAuthError(
        'Supabase is not configured. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local.'
      );
      return;
    }

    try {
      const supabase = createSupabaseBrowserClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: values.email,
        password: values.password,
      });

      if (signInError) {
        setAuthError(signInError.message || 'Invalid email or password.');
        return;
      }

      const sessionRes = await fetch('/api/auth/session', {
        method: 'GET',
        cache: 'no-store',
      });

      if (!sessionRes.ok) {
        const body = await sessionRes.json().catch(() => null);
        await supabase.auth.signOut();
        setAuthError(
          body?.error ||
            'Your account does not have an active organization membership.'
        );
        return;
      }

      await refreshUser();
      router.push(redirectTo);
      router.refresh();
    } catch {
      setAuthError('Unable to complete sign-in. Please try again.');
    }
  };

  const handleDemoLogin = async (role: AppRole) => {
    if (busy) return;
    setAuthError(null);
    setDemoLoadingRole(role);

    try {
      const res = await fetch('/api/auth/demo-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          data?.error || `Unable to sign in as demo ${role}.`
        );
      }

      const loadedUser = await refreshUser();
      if (!loadedUser) {
        throw new Error('Demo session could not be verified after login.');
      }

      router.push(data?.redirectTo || '/');
      router.refresh();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Demo authentication failed.'
      );
      setDemoLoadingRole(null);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-primary/30 bg-primary/10">
            <BrainCircuit className="h-6 w-6 text-primary" />
          </div>
          <h1 className="mt-4 text-xl font-semibold tracking-[0.16em] text-foreground">
            ECHO INTELLIGENCE
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            TRIVORA 2026 · Project Echo · Organizational Memory
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-6 shadow-xl">
          <div className="mb-5">
            <h2 className="text-lg font-semibold text-foreground">Sign in</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Authenticate with your organization credentials to access role-scoped knowledge.
            </p>
          </div>

          {!configured && !authError && !reason && (
            <Alert className="mb-4 border-primary/40 bg-primary/10 text-primary">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription className="text-xs">
                Supabase is not configured. Use <strong>Quick Demo Access</strong> below
                to explore with isolated demo organization data, or configure{' '}
                <code>.env.local</code> for live Supabase authentication.
              </AlertDescription>
            </Alert>
          )}

          {reason && REASON_MESSAGES[reason] && !authError && (
            <Alert
              className={`mb-4 ${
                reason === 'password_reset'
                  ? 'border-success/40 bg-success/10 text-success'
                  : 'border-warning/40 bg-warning/10 text-warning'
              }`}
            >
              <AlertCircle className="h-4 w-4" />
              <AlertDescription className="text-xs">
                {REASON_MESSAGES[reason]}
              </AlertDescription>
            </Alert>
          )}

          {authError && (
            <Alert variant="destructive" className="mb-4 border-destructive/50 bg-destructive/10">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription className="text-xs">{authError}</AlertDescription>
            </Alert>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="email">Work email</Label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="name@trivora.org"
                  className="pl-9"
                  disabled={busy}
                  {...register('email')}
                />
              </div>
              {errors.email && (
                <p className="text-xs text-destructive">{errors.email.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Password</Label>
                <Link
                  href="/forgot-password"
                  className="text-xs text-primary hover:underline"
                >
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  className="pl-9 pr-10"
                  disabled={busy}
                  {...register('password')}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  tabIndex={-1}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              {errors.password && (
                <p className="text-xs text-destructive">{errors.password.message}</p>
              )}
            </div>

            <Button type="submit" className="w-full" disabled={busy}>
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Signing in…
                </>
              ) : (
                'Sign in'
              )}
            </Button>
          </form>

          <div className="mt-5 flex items-center gap-2 rounded-lg border border-border bg-secondary/40 px-3 py-2.5 text-[11px] text-muted-foreground">
            <ShieldCheck className="h-4 w-4 shrink-0 text-primary" />
            <span>
              Protected by Supabase Auth &amp; server-enforced RBAC (Admin, Manager, Employee).
            </span>
          </div>
        </div>

        {/* Quick Demo Access */}
        <section
          aria-label="Quick Demo Access"
          className="rounded-xl border border-border bg-card p-5 shadow-xl"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Quick Demo Access
              </h2>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Real Supabase authentication into an isolated demo organization.
              </p>
            </div>
            <Badge
              variant="outline"
              className="shrink-0 whitespace-nowrap border-warning/40 bg-warning/10 text-[10px] text-warning"
            >
              Demo Org
            </Badge>
          </div>

          <div className="space-y-2.5">
            {DEMO_ROLE_CARDS.map((card) => {
              const Icon = card.icon;
              const isLoading = demoLoadingRole === card.role;
              return (
                <button
                  key={card.role}
                  type="button"
                  disabled={busy}
                  onClick={() => handleDemoLogin(card.role)}
                  className={`flex w-full items-center gap-3 rounded-lg border bg-secondary/30 p-3 text-left transition-colors hover:bg-secondary/60 disabled:cursor-not-allowed disabled:opacity-60 ${card.accentClass}`}
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-card">
                    {isLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin text-primary" />
                    ) : (
                      <Icon className="h-4 w-4" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold tracking-wider text-foreground">
                      {card.title}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {card.description}
                    </p>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-foreground">
                    {isLoading ? 'Signing in…' : card.actionLabel}
                    {!isLoading && <ArrowRight className="h-3 w-3" />}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-background">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
