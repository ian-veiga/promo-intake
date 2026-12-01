import { notFound } from "next/navigation";
import { Suspense } from "react";

import { select } from "@/lib/db";
import { dateBR, dateTimeBR } from "@/lib/format";
import type { ReceivedRow, UploadSummary } from "@/lib/types";

import { EnrichTrigger } from "./enrich-trigger";
import { RowsTabs } from "./rows-tabs";

export default function UploadPage({ params }: PageProps<"/lotes/[id]">) {
  return (
    <Suspense fallback={<p className="text-slate-500">Carregando lote…</p>}>
      <UploadContent params={params} />
    </Suspense>
  );
}

async function UploadContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();

  const [summaries, invariants, rows] = await Promise.all([
    select<UploadSummary>("v_upload_summary", { select: "*", upload_id: `eq.${id}` }),
    select<Invariants>("v_invariants", { select: "*", upload_id: `eq.${id}` }),
    select<ReceivedRow>("received_rows", {
      select: "*,row_reasons(code,severity,priority,message,facts,ai_explanation)",
      upload_id: `eq.${id}`,
      order: "line_number.asc",
    }),
  ]);
  const summary = summaries[0];
  if (!summary) notFound();
  for (const row of rows) row.row_reasons.sort((a, b) => a.priority - b.priority);

  const inv = invariants[0];
  const checkOk = Boolean(inv?.totals_add_up && inv.registered_matches_erp && inv.erp_rows_are_registered);
  const needsAi = rows.some((r) => r.status !== "registered" && r.row_reasons.some((x) => x.ai_explanation === null));

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Lote #{summary.upload_id}</h1>
        <p className="text-sm text-slate-600">
          {summary.file_name} · recebido em {dateBR(summary.received_on)} · enviado {dateTimeBR(summary.uploaded_at)}
          {summary.mapping_source === "ai_confirmed" && " · colunas confirmadas pelo usuário"}
        </p>
      </div>

      <section className="grid gap-3 sm:grid-cols-4">
        <Total label="Recebidas" value={summary.received} tone="slate" />
        <Total label="Cadastradas" value={summary.registered} tone="emerald" />
        <Total label="Em revisão" value={summary.review} tone="amber" />
        <Total label="Rejeitadas" value={summary.rejected} tone="red" />
      </section>
      <p className={`text-xs ${checkOk ? "text-slate-500" : "font-medium text-red-700"}`}>
        Conferência: {summary.received} recebidas = {summary.registered} + {summary.review} + {summary.rejected}{" "}
        {checkOk ? "✓" : "— não confere!"} · cadastradas = linhas no ERP {inv?.registered_matches_erp ? "✓" : "✗"} (verificado
        no banco: v_upload_summary e v_invariants)
      </p>

      <EnrichTrigger uploadId={summary.upload_id} pending={needsAi} />
      <RowsTabs rows={rows} />
    </div>
  );
}

type Invariants = {
  upload_id: number;
  totals_add_up: boolean;
  registered_matches_erp: boolean;
  erp_rows_are_registered: boolean;
};

const TONES = {
  slate: "border-slate-200 bg-white",
  emerald: "border-emerald-200 bg-emerald-50",
  amber: "border-amber-200 bg-amber-50",
  red: "border-red-200 bg-red-50",
} as const;

function Total({ label, value, tone }: { label: string; value: number; tone: keyof typeof TONES }) {
  return (
    <div className={`rounded-lg border p-4 ${TONES[tone]}`}>
      <div className="text-sm text-slate-600">{label}</div>
      <div className="text-3xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}
