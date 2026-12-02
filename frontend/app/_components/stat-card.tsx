import Link from "next/link";

import { STATUS } from "@/lib/status";
import type { Status } from "@/lib/types";

// Presentational only: the value is passed in already computed by SQL (CLAUDE.md rule 6).

type Props = {
  label: string;
  value: number;
  status?: Status; // omitted = neutral card (e.g. "Recebidas")
  href?: string; // when set, the whole card is a link to the matching list
  index?: number; // position in the row, for the staggered entrance
};

export function StatCard({ label, value, status, href, index = 0 }: Props) {
  const tone = status ? STATUS[status] : null;
  const body = (
    <>
      <div className="flex h-5 items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-medium text-stone-600">
          <span aria-hidden className={`size-2 rounded-full ${tone ? tone.dot : "bg-stone-400"}`} />
          {label}
        </span>
        {href && (
          <span aria-hidden className="text-stone-400 transition-transform group-hover:translate-x-0.5 group-hover:text-ink">
            →
          </span>
        )}
      </div>
      <div className="mt-2 font-mono text-4xl font-medium tracking-tight tabular-nums text-ink">{value}</div>
      <div className="mt-1 text-xs text-stone-500">{href ? "Ver lista" : "Todas as linhas"}</div>
    </>
  );
  const className = `group block animate-rise rounded-xl border p-4 ${tone ? tone.box : "border-line bg-surface"} ${
    href ? "transition-shadow hover:shadow-[0_2px_0_0_var(--color-ink)]" : ""
  }`;
  const style = { animationDelay: `${index * 40}ms` };

  return href ? (
    <Link href={href} className={className} style={style} aria-label={`${label}: ${value}. Ver lista`}>
      {body}
    </Link>
  ) : (
    <div className={className} style={style}>
      {body}
    </div>
  );
}
