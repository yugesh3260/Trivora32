'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bell,
  BrainCircuit,
  CalendarClock,
  ClipboardCheck,
  FolderKanban,
  HelpCircle,
  LayoutDashboard,
  Library,
  LogOut,
  Menu,
  Network,
  Settings,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/components/providers/auth-provider';
import { getInitials, ROLE_META, type AppRole } from '@/lib/auth/rbac';

interface NavItem {
  href: string;
  label: string;
  icon: React.ElementType;
  roles: AppRole[];
}

const navItems: NavItem[] = [
  { href: '/', label: 'Overview', icon: LayoutDashboard, roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'] },
  { href: '/projects', label: 'Projects & Teams', icon: FolderKanban, roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'] },
  { href: '/submissions', label: 'Submissions & Reviews', icon: ClipboardCheck, roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'] },
  { href: '/library', label: 'Knowledge Library', icon: Library, roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'] },
  { href: '/assistant', label: 'AI Knowledge Assistant', icon: Sparkles, roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'] },
  { href: '/discovery', label: 'Forgotten Knowledge', icon: HelpCircle, roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'] },
  { href: '/graph', label: 'Knowledge Graph', icon: Network, roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'] },
  { href: '/timeline', label: 'Timeline', icon: CalendarClock, roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'] },
  { href: '/insights', label: 'Insights & Analytics', icon: Activity, roles: ['ADMIN', 'MANAGER'] },
  { href: '/admin', label: 'Admin & Audit', icon: ShieldCheck, roles: ['ADMIN'] },
  { href: '/settings', label: 'Settings', icon: Settings, roles: ['ADMIN', 'MANAGER', 'EMPLOYEE'] },
];

const PUBLIC_SHELL_EXCLUDED = ['/login', '/forgot-password', '/reset-password'];

function NavLinks({
  role,
  onNavigate,
}: {
  role: AppRole | null;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const visibleItems = useMemo(() => {
    if (!role) return navItems.filter((item) => item.roles.includes('EMPLOYEE'));
    return navItems.filter((item) => item.roles.includes(role));
  }, [role]);

  return (
    <nav className="flex flex-col gap-1 px-3">
      {visibleItems.map(({ href, label, icon: Icon }) => {
        const active =
          href === '/' ? pathname === '/' : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            className={cn(
              'flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors',
              active
                ? 'bg-secondary text-foreground'
                : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
            )}
          >
            <Icon
              className={cn('h-4 w-4 shrink-0', active && 'text-primary')}
            />
            <span className="truncate">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-3 px-6 py-6">
      <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-primary/30 bg-primary/10">
        <BrainCircuit className="h-5 w-5 text-primary" />
      </div>
      <div className="leading-tight">
        <p className="text-sm font-semibold tracking-[0.18em] text-foreground">
          ECHO INTELLIGENCE
        </p>
        <p className="text-[11px] text-muted-foreground">
          Your Organization Never Forgets.
        </p>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifications, setNotifications] = useState<
    { id: string; title: string; message: string; is_read: boolean; created_at: string }[]
  >([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const pathname = usePathname();
  const { user, loading, signOut } = useAuth();

  useEffect(() => {
    if (!user) return;
    let active = true;
    fetch('/api/notifications', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) {
          setNotifications(d.notifications ?? []);
          setUnreadCount(d.unreadCount ?? 0);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user, pathname]);

  const markAllNotificationsRead = async () => {
    await fetch('/api/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ markAll: true }),
    }).catch(() => {});
    setUnreadCount(0);
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  if (PUBLIC_SHELL_EXCLUDED.includes(pathname)) {
    return <>{children}</>;
  }

  const roleMeta = user ? ROLE_META[user.role] : null;
  const initials = user ? getInitials(user.fullName, user.email) : '··';

  return (
    <div className="flex min-h-screen">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-border bg-sidebar lg:flex">
        <Brand />
        <div className="flex-1 overflow-y-auto scrollbar-slim">
          <NavLinks role={user?.role ?? null} />
        </div>
        <div className="mt-auto space-y-3 p-4">
          <div className="rounded-lg border border-border bg-card p-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-foreground">
                {user ? roleMeta?.label : 'Session'}
              </p>
              {user && roleMeta ? (
                <Badge variant="outline" className={cn('text-[10px]', roleMeta.badgeClass)}>
                  {user.role}
                </Badge>
              ) : (
                <Badge variant="outline" className="text-[10px] border-border text-muted-foreground">
                  {loading ? 'Checking…' : 'Guest'}
                </Badge>
              )}
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              {user
                ? `${user.organizationName}${user.isDemo ? ' (Isolated Demo)' : ''} · ${
                    user.role === 'ADMIN'
                      ? 'Org-wide access'
                      : `${user.projectIds.length} assigned project${user.projectIds.length === 1 ? '' : 's'}`
                  }`
                : 'Supabase Auth & RBAC active.'}
            </p>
          </div>
        </div>
      </aside>

      {/* Mobile sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-background/80 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 flex w-72 flex-col border-r border-border bg-sidebar">
            <div className="flex items-center justify-between">
              <Brand />
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <NavLinks
              role={user?.role ?? null}
              onNavigate={() => setMobileOpen(false)}
            />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
        {/* Topbar */}
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border glass-panel px-4 lg:px-8">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </Button>
          <p className="hidden text-xs text-muted-foreground md:block">
            {user?.organizationName || 'TRIVORA 2026 · Project Echo'} · Organizational Memory
          </p>
          <div className="ml-auto flex items-center gap-3">
            {user?.isDemo && (
              <Badge
                variant="outline"
                className="border-warning/50 bg-warning/10 text-[11px] font-semibold text-warning"
              >
                DEMO MODE
              </Badge>
            )}
            {user && roleMeta && (
              <Badge
                variant="outline"
                className={cn('gap-1.5 text-[11px]', roleMeta.badgeClass)}
              >
                <ShieldCheck className="h-3 w-3" />
                {roleMeta.label}
              </Badge>
            )}

            {user && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="relative h-8 w-8 rounded-full border border-border"
                    aria-label="Notifications"
                  >
                    <Bell className="h-4 w-4 text-muted-foreground" />
                    {unreadCount > 0 && (
                      <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-warning px-1 text-[10px] font-semibold text-background">
                        {unreadCount}
                      </span>
                    )}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-80">
                  <DropdownMenuLabel className="flex items-center justify-between">
                    <span className="text-xs font-semibold">Discovery Alerts</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllNotificationsRead}
                        className="text-[11px] font-normal text-primary hover:underline"
                      >
                        Mark all read
                      </button>
                    )}
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {notifications.length === 0 ? (
                    <div className="px-3 py-4 text-center text-xs text-muted-foreground">
                      No discovery notifications yet.
                    </div>
                  ) : (
                    notifications.slice(0, 5).map((n) => (
                      <DropdownMenuItem key={n.id} asChild>
                        <Link
                          href="/discovery"
                          className="flex cursor-pointer flex-col items-start gap-0.5 py-2"
                        >
                          <span className={cn('text-xs font-medium', !n.is_read && 'text-primary')}>
                            {n.title}
                          </span>
                          <span className="line-clamp-2 text-[11px] text-muted-foreground">
                            {n.message}
                          </span>
                        </Link>
                      </DropdownMenuItem>
                    ))
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-secondary p-0 text-xs font-medium hover:border-primary/40"
                  aria-label="Account menu"
                >
                  {initials}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel className="font-normal">
                  <div className="flex flex-col space-y-1">
                    <p className="text-sm font-medium leading-none text-foreground">
                      {user?.fullName || 'Authenticated User'}
                    </p>
                    <p className="text-xs leading-none text-muted-foreground">
                      {user?.email || 'Loading session…'}
                    </p>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/settings" className="cursor-pointer">
                    <UserIcon className="mr-2 h-4 w-4" />
                    Preferences &amp; Settings
                  </Link>
                </DropdownMenuItem>
                {user?.role === 'ADMIN' && (
                  <DropdownMenuItem asChild>
                    <Link href="/admin" className="cursor-pointer">
                      <ShieldCheck className="mr-2 h-4 w-4" />
                      Admin &amp; Audit Logs
                    </Link>
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => signOut()}
                  className="cursor-pointer text-destructive focus:text-destructive"
                >
                  <LogOut className="mr-2 h-4 w-4" />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main className="flex-1 px-4 py-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
