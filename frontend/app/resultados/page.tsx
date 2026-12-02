import { connection } from "next/server";
import { Suspense } from "react";

import { rpc, select } from "@/lib/db";
import { isStatus } from "@/lib/status";
import type { Product, ReceivedRow, UploadSummary } from "@/lib/types";

import { RowsTabs } from "../lotes/[id]/rows-tabs";
import { StatCard } from "../_components/stat-card";
import { Footnote, PageHeader, Skeleton } from "../_components/ui";

// Every processed row, from every batch, split into the three lists. Totals come from
// dashboard_kpis (SQL), the same function the dashboard uses, so both pages always agree.

type Kpis = { received: number; registered: number; review: number; rejected: number; check_ok: boolean };

export default function ResultsPage({ searchParams }: PageProps<"/resultados">) {
  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Resultados" title="Linhas processadas">
        Todas as linhas recebidas, de todos os lotes, separadas em cadastradas, em revisão e rejeitadas, sempre com o
        motivo. As linhas em revisão podem ser aprovadas ou rejeitadas aqui.
      </PageHeader>
      <Suspense
        fallback={
          <div className="space-y-6">
            <Skeleton className="h-28" />
            <Skeleton className="h-64" />
          </div>
        }
      >
        <ResultsContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ResultsContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection(); // always fresh from the database; never prerendered
  const sp = await searchParams;
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]?.[0] : (sp[k] as string | undefined));
  const rawTab = one("tab");
  const tab = isStatus(rawTab) ? rawTab : undefined;
  const rawUpload = one("lote");
  const upload = rawUpload && /^\d+$/.test(rawUpload) ? rawUpload : undefined;

  const rowParams: Record<string, string> = {
    select: "*,row_reasons(code,severity,priority,message,facts,ai_explanation)",
    order: "upload_id.desc,line_number.asc",
  };
  if (upload) rowParams.upload_id = `eq.${upload}`;

  const [kpiRows, uploads, rows, catalog] = await Promise.all([
    rpc<Kpis[]>("dashboard_kpis", {
      p_upload_id: upload ? Number(upload) : null,
      p_branch: null,
      p_product: null,
      p_from: null,
      p_to: null,
    }),
    select<UploadSummary>("v_upload_summary", { select: "upload_id,file_name,received_on", order: "upload_id.desc" }),
    select<ReceivedRow>("received_rows", rowParams),
    select<Product>("products", { select: "code,description,current_price,cost" }),
  ]);
  const products = Object.fromEntries(catalog.map((p) => [p.code, p]));
  for (const row of rows) row.row_reasons.sort((a, b) => a.priority - b.priority);
  const k = kpiRows[0];
  const link = (status: string) => `/resultados?tab=${status}${upload ? `&lote=${upload}` : ""}`;

  return (
    <div className="space-y-8">
      <form method="get" className="flex flex-wrap items-end gap-3 text-sm">
        <label className="grid gap-1">
          <span className="text-stone-600">Lote</span>
          <select name="lote" defaultValue={upload ?? ""} className="min-w-64 rounded-md border border-stone-300 bg-surface px-3 py-2">
            <option value="">Todos os lotes</option>
            {uploads.map((u) => (
              <option key={u.upload_id} value={u.upload_id}>
                #{u.upload_id} · {u.file_name}
              </option>
            ))}
          </select>
        </label>
        {tab && <input type="hidden" name="tab" value={tab} />}
        <button className="rounded-md bg-ink px-4 py-2 font-medium text-white hover:bg-stone-700">Aplicar</button>
      </form>

      <section className="space-y-2">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Recebidas" value={k.received} index={0} />
          <StatCard label="Cadastradas" value={k.registered} status="registered" href={link("registered")} index={1} />
          <StatCard label="Em revisão" value={k.review} status="review" href={link("review")} index={2} />
          <StatCard label="Rejeitadas" value={k.rejected} status="rejected" href={link("rejected")} index={3} />
        </div>
        <Footnote>
          Conferência: {k.received} = {k.registered} + {k.review} + {k.rejected} {k.check_ok ? "✓" : "— não confere!"} ·
          totais da função SQL dashboard_kpis
        </Footnote>
      </section>

      <RowsTabs key={`${tab ?? "default"}-${upload ?? "all"}`} rows={rows} initialTab={tab} showUpload={!upload} products={products} />
    </div>
  );
}
