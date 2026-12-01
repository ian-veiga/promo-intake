import labels from "./reason-labels.json";

// Display helpers only. No totals are computed here (CLAUDE.md rule 6).

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function money(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  return BRL.format(Number(value));
}

/** ISO date (YYYY-MM-DD) -> DD/MM/YYYY, without timezone shifts. */
export function dateBR(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

export function dateTimeBR(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Recife",
  }).format(new Date(iso));
}

type LabelEntry = { label: string; severity: string; priority: number };
const LABELS = labels as Record<string, LabelEntry>;

export function reasonLabel(code: string | null | undefined): string {
  if (!code) return "—";
  return LABELS[code]?.label ?? code;
}

export function todayRecife(): string {
  // YYYY-MM-DD in America/Recife (en-CA formats as ISO).
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Recife" }).format(new Date());
}
