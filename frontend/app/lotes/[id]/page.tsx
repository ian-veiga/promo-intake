import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { select } from "@/lib/db";
import { dateBR, dateTimeBR } from "@/lib/format";
import { isStatus } from "@/lib/status";
import type { Product, ReceivedRow, UploadSummary } from "@/lib/types";

import { StatCard } from "../../_components/stat-card";
import { Footnote, PageHeader, Skeleton } from "../../_components/ui";
import { EnrichTrigger } from "./enrich-trigger";
import { RowsTabs } from "./rows-tabs";

export default function UploadPage({ params, searchParams }: PageProps<"/lotes/[id]">) {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <Skeleton className="h-16 w-1/2" />
          <Skeleton className="h-28" />
          <Skeleton className="h-64" />
        </div>
      }
    >
      <UploadContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function UploadContent({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection(); // always read fresh from the database; never prerendered (same as the home page)
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^\d+$/.test(id)) notFound();
  const rawTab = Array.isArray(sp.tab) ? sp.tab[0] : sp.tab;
  const tab = isStatus(rawTab) ? rawTab : undefined;

  const [summaries, invariants, rows, catalog] = await Promise.all([
    select<UploadSummary>("v_upload_summary", { select: "*", upload_id: `eq.${id}` }),
    select<Invariants>("v_invariants", { select: "*", upload_id: `eq.${id}` }),
    select<ReceivedRow>("received_rows", {
      select: "*,row_reasons(code,severity,priority,message,facts,ai_explanation)",
      upload_id: `eq.${id}`,
      order: "line_number.asc",
    }),
    select<Product>("products", { select: "code,description,current_price,cost" }),
  ]);
  const products = Object.fromEntries(catalog.map((p) => [p.code, p]));
  const summary = summaries[0];
  if (!summary) notFound();
  for (const row of rows) row.row_reasons.sort((a, b) => a.priority - b.priority);

  const inv = invariants[0];
  const checkOk = Boolean(inv?.totals_add_up && inv.registered_matches_erp && inv.erp_rows_are_registered);
  const needsAi = rows.some((r) => r.status !== "registered" && r.row_reasons.some((x) => x.ai_explanation === null));
  const base = `/lotes/${summary.upload_id}`;

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <Link href="/resultados" className="text-sm text-stone-500 hover:text-ink">
          ← Todos os resultados
        </Link>
        <PageHeader eyebrow={`Lote #${summary.upload_id}`} title={summary.file_name}>
          Recebido em {dateBR(summary.received_on)} · enviado {dateTimeBR(summary.uploaded_at)}
          {summary.mapping_source === "ai_confirmed" && " · colunas confirmadas pelo usuário"}
        </PageHeader>
      </div>

      <section className="space-y-2">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Recebidas" value={summary.received} index={0} />
          <StatCard label="Cadastradas" value={summary.registered} status="registered" href={`${base}?tab=registered`} index={1} />
          <StatCard label="Em revisão" value={summary.review} status="review" href={`${base}?tab=review`} index={2} />
          <StatCard label="Rejeitadas" value={summary.rejected} status="rejected" href={`${base}?tab=rejected`} index={3} />
        </div>
        <Footnote>
          <span className={checkOk ? "" : "font-medium text-red-700"}>
            Conferência: {summary.received} recebidas = {summary.registered} + {summary.review} + {summary.rejected}{" "}
            {checkOk ? "✓" : "— não confere!"}
          </span>{" "}
          · cadastradas = linhas no ERP {inv?.registered_matches_erp ? "✓" : "✗"} · verificado no banco (v_upload_summary e
          v_invariants)
        </Footnote>
      </section>

      <EnrichTrigger uploadId={summary.upload_id} pending={needsAi} />
      {/* key: a card link changes ?tab, so the tabs start again from the new value */}
      <RowsTabs key={tab ?? "default"} rows={rows} initialTab={tab} products={products} />
    </div>
  );
}

type Invariants = {
  upload_id: number;
  totals_add_up: boolean;
  registered_matches_erp: boolean;
  erp_rows_are_registered: boolean;
};
