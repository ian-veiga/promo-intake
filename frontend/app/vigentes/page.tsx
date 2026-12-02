import { connection } from "next/server";
import { Suspense } from "react";

import { select } from "@/lib/db";
import { dateBR, money } from "@/lib/format";

import { PageHeader, Panel, Skeleton } from "../_components/ui";

// Stage is calculated in SQL (v_promotion_stages) from the dates, "today" in America/Recife (D6).

type Stage = "scheduled" | "active" | "ended";
type PromotionStage = {
  id: number;
  product_code: string;
  description: string;
  branch_code: string;
  branch_name: string;
  promo_price: number;
  current_price: number;
  start_date: string;
  end_date: string;
  registered_by: "auto" | "approved";
  upload_id: number;
  source_row_id: string | null;
  stage: Stage;
};

const STAGES: Record<Stage, { label: string; className: string }> = {
  active: { label: "Vigente", className: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
  scheduled: { label: "Agendada", className: "bg-sky-50 text-sky-800 ring-sky-200" },
  ended: { label: "Encerrada", className: "bg-stone-100 text-stone-600 ring-stone-200" },
};

export default function VigentesPage({ searchParams }: PageProps<"/vigentes">) {
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Promoções no ERP" title="Promoções cadastradas">
        A tabela que faz o papel do ERP. A situação (vigente, agendada, encerrada) é calculada pelas datas a cada consulta,
        no horário de Recife; nada disso fica gravado.
      </PageHeader>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <List searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function List({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection(); // always fresh from the database; never prerendered
  const sp = await searchParams;
  const raw = Array.isArray(sp.stage) ? sp.stage[0] : sp.stage;
  const stage = raw && raw in STAGES ? (raw as Stage) : undefined;

  const params: Record<string, string> = { select: "*", order: "start_date.asc,product_code.asc,branch_code.asc" };
  if (stage) params.stage = `eq.${stage}`;
  const rows = await select<PromotionStage>("v_promotion_stages", params);

  return (
    <div className="space-y-4">
      <nav aria-label="Filtrar por situação" className="inline-flex flex-wrap gap-1 rounded-lg border border-line bg-surface p-1 text-sm">
        <a
          href="/vigentes"
          aria-current={!stage ? "page" : undefined}
          className={`rounded-md px-3 py-1.5 ${!stage ? "bg-ink text-white" : "text-stone-600 hover:bg-stone-100"}`}
        >
          Todas
        </a>
        {(Object.keys(STAGES) as Stage[]).map((s) => (
          <a
            key={s}
            href={`/vigentes?stage=${s}`}
            aria-current={stage === s ? "page" : undefined}
            className={`rounded-md px-3 py-1.5 ${stage === s ? "bg-ink text-white" : "text-stone-600 hover:bg-stone-100"}`}
          >
            {STAGES[s].label}
          </a>
        ))}
      </nav>
      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-6 py-10 text-center text-sm text-stone-500">
          Nenhuma promoção nesta situação.
        </p>
      ) : (
        <Panel className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-line text-left text-xs uppercase tracking-wide text-stone-500">
              <tr>
                <th className="px-3 py-2">Situação</th>
                <th className="px-3 py-2">Produto</th>
                <th className="px-3 py-2">Filial</th>
                <th className="px-3 py-2 text-right">Preço promo</th>
                <th className="px-3 py-2 text-right">Preço atual</th>
                <th className="px-3 py-2">Período</th>
                <th className="px-3 py-2">Origem</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-stone-100 hover:bg-stone-50">
                  <td className="px-3 py-2">
                    <span className={`rounded px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${STAGES[r.stage].className}`}>
                      {STAGES[r.stage].label}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <span className="font-mono text-stone-500">{r.product_code}</span> {r.description}
                  </td>
                  <td className="px-3 py-2">
                    <span className="font-mono text-stone-500">{r.branch_code}</span> {r.branch_name}
                  </td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums text-ink">{money(r.promo_price)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-stone-500">{money(r.current_price)}</td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">
                    {dateBR(r.start_date)} → {dateBR(r.end_date)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-stone-600">
                    <a href={`/lotes/${r.upload_id}`} className="font-mono underline decoration-stone-300 underline-offset-2 hover:text-ink">
                      lote #{r.upload_id}
                    </a>{" "}
                    · {r.source_row_id} · {r.registered_by === "auto" ? "automático" : "aprovado"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </div>
  );
}
