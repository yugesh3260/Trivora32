import { cn } from '@/lib/utils';

export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('mb-6 flex flex-wrap items-end justify-between gap-4', className)}>
      <div className="max-w-2xl">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
        {description && (
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function DemoBanner({ note }: { note: string }) {
  return (
    <div className="mb-6 flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning/10 px-4 py-3">
      <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-warning" />
      <p className="text-xs leading-relaxed text-warning">{note}</p>
    </div>
  );
}
