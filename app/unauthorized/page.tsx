'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/components/providers/auth-provider';
import { ROLE_META } from '@/lib/auth/rbac';

function UnauthorizedContent() {
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const attempted = searchParams.get('from');

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-lg flex-col items-center justify-center text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-destructive/40 bg-destructive/10">
        <ShieldAlert className="h-7 w-7 text-destructive" />
      </div>
      <h1 className="mt-5 text-2xl font-semibold text-foreground">
        Access Restricted
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        You do not have permission to view{' '}
        {attempted ? <code className="text-foreground">{attempted}</code> : 'this area'}.
        Access is enforced by organization RBAC policies.
      </p>

      {user && (
        <div className="mt-4 flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-xs">
          <span className="text-muted-foreground">Signed in as {user.email}</span>
          <Badge variant="outline" className={ROLE_META[user.role].badgeClass}>
            {ROLE_META[user.role].label}
          </Badge>
        </div>
      )}

      <div className="mt-6 flex items-center gap-3">
        <Button asChild size="sm">
          <Link href="/">
            <ArrowLeft className="mr-2 h-4 w-4" /> Return to Overview
          </Link>
        </Button>
      </div>
    </div>
  );
}

export default function UnauthorizedPage() {
  return (
    <Suspense fallback={null}>
      <UnauthorizedContent />
    </Suspense>
  );
}
