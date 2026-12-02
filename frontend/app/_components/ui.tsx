import type { ReactNode } from "react";

// Small shared building blocks. No data access here.

export function PageHeader({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <header className="space-y-2">
      <p className="font-mono text-xs uppercase tracking-[0.14em] text-stone-500">{eyebrow}</p>
      <h1 className="text-3xl font-semibold tracking-tight text-ink">{title}</h1>
      {children && <div className="max-w-3xl text-[15px] leading-relaxed text-stone-600">{children}</div>}
    </header>
  );
}

export function SectionLabel({ n, children, aside }: { n: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line pb-2">
      <h2 className="flex items-baseline gap-3 text-base font-semibold text-ink">
        <span className="font-mono text-xs font-normal text-stone-400">{n}</span>
        {children}
      </h2>
      {aside && <div className="text-xs text-stone-500">{aside}</div>}
    </div>
  );
}

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-line bg-surface ${className}`}>{children}</div>;
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-xl bg-stone-200/70 ${className}`} />;
}

export function SparkIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={className}>
      <path
        d="M10 2.5l1.6 4.4 4.4 1.6-4.4 1.6L10 14.5l-1.6-4.4L4 8.5l4.4-1.6L10 2.5zM15.5 13l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8z"
        fill="currentColor"
      />
    </svg>
  );
}

export function Footnote({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-relaxed text-stone-500">{children}</p>;
}
