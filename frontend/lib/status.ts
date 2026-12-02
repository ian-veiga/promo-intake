import type { Status } from "./types";

// One place for how each status looks and is named (pt-BR). Colour always comes with a text label.

export const STATUS_ORDER: Status[] = ["registered", "review", "rejected"];

export const STATUS: Record<
  Status,
  { label: string; singular: string; tab: string; dot: string; chip: string; border: string; box: string; text: string }
> = {
  registered: {
    singular: "cadastrada",
    label: "Cadastradas",
    tab: "registered",
    dot: "bg-emerald-600",
    chip: "bg-emerald-50 text-emerald-800 ring-emerald-200",
    border: "border-l-emerald-500",
    box: "border-emerald-200 bg-emerald-50/70",
    text: "text-emerald-800",
  },
  review: {
    singular: "em revisão",
    label: "Em revisão",
    tab: "review",
    dot: "bg-amber-500",
    chip: "bg-amber-50 text-amber-900 ring-amber-200",
    border: "border-l-amber-500",
    box: "border-amber-200 bg-amber-50/70",
    text: "text-amber-900",
  },
  rejected: {
    singular: "rejeitada",
    label: "Rejeitadas",
    tab: "rejected",
    dot: "bg-red-600",
    chip: "bg-red-50 text-red-800 ring-red-200",
    border: "border-l-red-500",
    box: "border-red-200 bg-red-50/70",
    text: "text-red-800",
  },
};

export function isStatus(value: string | undefined): value is Status {
  return value === "registered" || value === "review" || value === "rejected";
}
