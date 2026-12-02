// Presentational only: the value is passed in already computed by SQL (CLAUDE.md rule 6).

const TONES = {
  slate: { box: "border-slate-200 bg-white", dot: "bg-slate-400" },
  emerald: { box: "border-emerald-200 bg-emerald-50", dot: "bg-emerald-500" },
  amber: { box: "border-amber-200 bg-amber-50", dot: "bg-amber-500" },
  red: { box: "border-red-200 bg-red-50", dot: "bg-red-500" },
} as const;

export type Tone = keyof typeof TONES;

export function StatCard({ label, value, tone = "slate" }: { label: string; value: number; tone?: Tone }) {
  return (
    <div className={`rounded-xl border p-4 ${TONES[tone].box}`}>
      <div className="flex items-center gap-2 text-sm font-medium text-slate-600">
        <span aria-hidden className={`size-2 rounded-full ${TONES[tone].dot}`} />
        {label}
      </div>
      <div className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{value}</div>
    </div>
  );
}
