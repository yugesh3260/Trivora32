import { cn } from '@/lib/utils';
import {
  BrainCircuit,
  CalendarClock,
  CheckCircle2,
  FileText,
  HelpCircle,
  Library,
  Loader2,
  Search,
  Clock,
  AlertTriangle,
} from 'lucide-react';
import type { ProcessingStatus } from '@/lib/demo-data';

const iconMap = {
  document: FileText,
  records: Library,
  project: BrainCircuit,
  decision: CheckCircle2,
  discovery: HelpCircle,
  timeline: CalendarClock,
  search: Search,
} as const;

export function StatCard({
  label,
  value,
  delta,
  icon,
}: {
  label: string;
  value: string | number;
  delta?: string;
  icon: keyof typeof iconMap;
}) {
  const Icon = iconMap[icon];
  return (
    <div className="rounded-xl border border-border bg-card p-5 transition-colors hover:border-primary/30">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          {label}
        </p>
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10">
          <Icon className="h-4 w-4 text-primary" />
        </div>
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        <p className="text-3xl font-semibold tracking-tight text-foreground">{value}</p>
        {delta && <span className="text-xs font-medium text-success">+{delta}</span>}
      </div>
    </div>
  );
}

export function SectionCard({
  title,
  description,
  action,
  children,
  className,
  contentClassName,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  return (
    <section className={cn('rounded-xl border border-border bg-card', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold text-foreground">{title}</h2>
          {description && (
            <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
          )}
        </div>
        {action}
      </div>
      <div className={cn('p-5', contentClassName)}>{children}</div>
    </section>
  );
}

export function StatusBadge({ status }: { status: ProcessingStatus }) {
  const map: Record<ProcessingStatus, { label: string; className: string; icon: React.ElementType }> = {
    indexed: {
      label: 'Indexed',
      className: 'border-success/40 text-success bg-success/10',
      icon: CheckCircle2,
    },
    processing: {
      label: 'Processing',
      className: 'border-primary/40 text-primary bg-primary/10',
      icon: Loader2,
    },
    queued: {
      label: 'Queued',
      className: 'border-warning/40 text-warning bg-warning/10',
      icon: Clock,
    },
    failed: {
      label: 'Failed',
      className: 'border-destructive/40 text-destructive bg-destructive/10',
      icon: AlertTriangle,
    },
  };
  const { label, className, icon: Icon } = map[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
        className
      )}
    >
      <Icon className={cn('h-3 w-3', status === 'processing' && 'animate-spin')} />
      {label}
    </span>
  );
}

export function EmptyState({
  icon: Icon = Search,
  title,
  description,
}: {
  icon?: React.ElementType;
  title: string;
  description: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border px-6 py-12 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-secondary">
        <Icon className="h-5 w-5 text-muted-foreground" />
      </div>
      <p className="mt-3 text-sm font-medium text-foreground">{title}</p>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">{description}</p>
    </div>
  );
}
