'use client';

import * as React from 'react';

import { cn } from '@/lib/utils';

/**
 * Plain-div progress bar (same API as the Radix wrapper).
 * Replaces @radix-ui/react-progress because its warning template literal
 * breaks Next 13's server chunk compilation in this environment.
 */
const Progress = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & { value?: number | null; max?: number }
>(({ className, value = 0, max = 100, ...props }, ref) => {
  const pct = value == null ? 0 : Math.min(100, Math.max(0, (value / max) * 100));
  return (
    <div
      ref={ref}
      className={cn('relative h-4 w-full overflow-hidden rounded-full bg-secondary', className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value == null ? undefined : Math.round(value)}
      {...props}
    >
      <div
        className="h-full w-full flex-1 bg-primary transition-all"
        style={{ transform: `translateX(-${100 - pct}%)` }}
      />
    </div>
  );
});
Progress.displayName = 'Progress';

export { Progress };
