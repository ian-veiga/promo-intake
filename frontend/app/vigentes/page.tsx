import { Suspense } from "react";

import { select } from "@/lib/db";
import { dateBR, money } from "@/lib/format";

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
  active: { label: "Vigente", className: "bg-emerald-100 text-emerald-800" },
  scheduled: { label: "Agendada", className: "bg-blue-100 text-blue-800" },
  ended: { label: "Encerrada", className: "bg-slate-200 text-slate-700" },
};

export default function VigentesPage({ searchParams }: PageProps<"/vigentes">) {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Promoções cadastradas</h1>
        <p className="text-sm text-slate-600">
          A situação é calculada pelas datas a cada consulta (horário de Recife); nada disso fica gravado.
        </p>
      </div>
      <Suspense fallback={<p className="text-slate-500">Carregando…</p>}>
        <List searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function List({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const raw = Array.isArray(sp.stage) ? sp.stage[0] : sp.stage;
  const stage = raw && raw in STAGES ? (raw as Stage) : undefined;

  const params: Record<string, string> = { select: "*", order: "start_date.asc,product_code.asc,branch_code.asc" };
  if (stage) params.stage = `eq.${stage}`;
  const rows = await select<PromotionStage>("v_promotion_stages", params);

  return (
    <div className="space-y-4">
      <nav className="flex gap-2 text-sm">
        <a href="/vigentes" className={`rounded px-3 py-1 ${!stage ? "bg-slate-900 text-white" : "bg-white text-slate-700"}`}>
          Todas
        </a>
        {(Object.keys(STAGES) as Stage[]).map((s) => (
          <a
            key={s}
            href={`/vigentes?stage=${s}`}
            className={`rounded px-3 py-1 ${stage === s ? "bg-slate-900 text-white" : "bg-white text-slate-700"}`}
          >
            {STAGES[s].label}
          </a>
        ))}
      </nav>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-500">Nenhuma promoção nesta situação.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-600">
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
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="px-3 py-2">
                    <span className={`rounded px-2 py-0.5 text-xs font-medium ${STAGES[r.stage].className}`}>
                      {STAGES[r.stage].label}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    {r.product_code} · {r.description}
                  </td>
                  <td className="px-3 py-2">
                    {r.branch_code} · {r.branch_name}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{money(r.promo_price)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-500">{money(r.current_price)}</td>
                  <td className="px-3 py-2">
                    {dateBR(r.start_date)} → {dateBR(r.end_date)}
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-600">
                    <a href={`/lotes/${r.upload_id}`} className="text-blue-700 hover:underline">
                      lote #{r.upload_id}
                    </a>{" "}
                    · {r.source_row_id} · {r.registered_by === "auto" ? "automático" : "aprovado"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
