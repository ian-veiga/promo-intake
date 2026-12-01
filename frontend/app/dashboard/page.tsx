import { Suspense } from "react";

import { rpc, select } from "@/lib/db";
import { reasonLabel } from "@/lib/format";
import type { UploadSummary } from "@/lib/types";

// Every number on this page comes from a dashboard_* SQL function (supabase/migrations/004_dashboard.sql).
// "Ver origem" shows that function's SQL as stored in the database (dashboard_sources()).

type Filters = { upload?: string; branch?: string; product?: string; from?: string; to?: string };

type Kpis = { received: number; registered: number; review: number; rejected: number; check_ok: boolean };
type ReasonCount = { reason: string; total: number };
type CategoryDiscount = { category: string; promotions: number; avg_discount_pct: number };
type BranchRate = { branch_code: string; branch_name: string; received: number; exceptions: number; exception_rate_pct: number };
type RequesterExc = { requester: string; received: number; exceptions: number };
type Source = { name: string; definition: string };

export default function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
      <Suspense fallback={<p className="text-slate-500">Carregando…</p>}>
        <DashboardContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function clean(sp: Record<string, string | string[] | undefined>): Filters {
  const one = (k: string) => {
    const v = sp[k];
    const s = Array.isArray(v) ? v[0] : v;
    return s && s.trim() ? s.trim() : undefined;
  };
  const date = (k: string) => {
    const v = one(k);
    return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined;
  };
  const upload = one("upload");
  return {
    upload: upload && /^\d+$/.test(upload) ? upload : undefined,
    branch: one("branch"),
    product: one("product"),
    from: date("from"),
    to: date("to"),
  };
}

async function DashboardContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const f = clean(await searchParams);
  const args = {
    p_upload_id: f.upload ? Number(f.upload) : null,
    p_branch: f.branch ?? null,
    p_product: f.product ?? null,
    p_from: f.from ?? null,
    p_to: f.to ?? null,
  };

  const [kpiRows, reasons, categories, branches, requesters, sources, uploads, branchList, productList] = await Promise.all([
    rpc<Kpis[]>("dashboard_kpis", args),
    rpc<ReasonCount[]>("dashboard_rejections_by_reason", args),
    rpc<CategoryDiscount[]>("dashboard_avg_discount_by_category", args),
    rpc<BranchRate[]>("dashboard_branch_exception_rate", args),
    rpc<RequesterExc[]>("dashboard_requester_exceptions", args),
    rpc<Source[]>("dashboard_sources"),
    select<UploadSummary>("v_upload_summary", { select: "upload_id,file_name", order: "upload_id.desc" }),
    select<{ code: string; name: string }>("branches", { select: "code,name", order: "code" }),
    select<{ code: string; description: string }>("products", { select: "code,description", order: "code" }),
  ]);
  const k = kpiRows[0];
  const sql = Object.fromEntries(sources.map((s) => [s.name, s.definition]));
  const periodActive = Boolean(f.from || f.to);
  const topBranch = branches[0];
  const topRequester = requesters.find((r) => r.exceptions > 0);

  return (
    <div className="space-y-8">
      <form method="get" className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-4 text-sm">
        <FilterSelect name="upload" label="Lote" value={f.upload} options={uploads.map((u) => [String(u.upload_id), `#${u.upload_id} · ${u.file_name}`])} />
        <FilterSelect name="branch" label="Filial" value={f.branch} options={branchList.map((b) => [b.code, `${b.code} · ${b.name}`])} />
        <FilterSelect name="product" label="Produto" value={f.product} options={productList.map((p) => [p.code, `${p.code} · ${p.description}`])} />
        <label className="grid gap-1">
          <span className="text-slate-600">De</span>
          <input type="date" name="from" defaultValue={f.from} className="rounded border border-slate-300 p-1.5" />
        </label>
        <label className="grid gap-1">
          <span className="text-slate-600">Até</span>
          <input type="date" name="to" defaultValue={f.to} className="rounded border border-slate-300 p-1.5" />
        </label>
        <button className="rounded bg-slate-900 px-4 py-2 font-medium text-white">Filtrar</button>
        <a href="/dashboard" className="px-2 py-2 text-slate-600 hover:underline">
          Limpar
        </a>
      </form>
      {periodActive && (
        <p className="-mt-5 text-xs text-slate-500">
          Filtro de período ativo: entram as linhas cuja promoção se sobrepõe ao período. Linhas sem datas válidas ficam de
          fora.
        </p>
      )}

      <section className="space-y-2">
        <div className="grid gap-3 sm:grid-cols-4">
          <Kpi label="Recebidas" value={k.received} />
          <Kpi label="Cadastradas" value={k.registered} />
          <Kpi label="Em revisão" value={k.review} />
          <Kpi label="Rejeitadas" value={k.rejected} />
        </div>
        <p className={`text-xs ${k.check_ok ? "text-slate-500" : "font-medium text-red-700"}`}>
          Conferência: {k.received} = {k.registered} + {k.review} + {k.rejected} {k.check_ok ? "✓" : "— não confere!"}
        </p>
        <Origin sql={sql.dashboard_kpis} also={sql.dashboard_rows} />
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Rejeições por motivo principal</h2>
        {reasons.length === 0 ? (
          <p className="text-sm text-slate-500">Nenhuma rejeição no filtro atual.</p>
        ) : (
          <RejectionBars data={reasons} total={k.rejected} />
        )}
        <Origin sql={sql.dashboard_rejections_by_reason} also={sql.dashboard_rows}>
          <table className="mt-2 text-xs">
            <tbody>
              {reasons.map((r) => (
                <tr key={r.reason}>
                  <td className="pr-4 font-mono">{r.reason}</td>
                  <td className="tabular-nums">{r.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Origin>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Insights</h2>
        <Insight
          text={
            categories.length
              ? `Maior desconto médio nas promoções cadastradas: ${categories[0].category} (${fmtPct(categories[0].avg_discount_pct)} sobre o preço atual, ${categories[0].promotions} promoções).`
              : "Ainda não há promoções cadastradas no filtro atual."
          }
          sql={sql.dashboard_avg_discount_by_category}
        >
          <MiniTable
            head={["Categoria", "Promoções", "Desconto médio"]}
            rows={categories.map((c) => [c.category, String(c.promotions), fmtPct(c.avg_discount_pct)])}
          />
        </Insight>
        <Insight
          text={
            topBranch && topBranch.exceptions > 0
              ? `Filial ativa com maior taxa de exceções: ${topBranch.branch_code} · ${topBranch.branch_name} (${fmtPct(topBranch.exception_rate_pct)}: ${topBranch.exceptions} de ${topBranch.received} linhas foram para revisão ou rejeição).`
              : "Nenhuma exceção em filiais ativas no filtro atual."
          }
          sql={sql.dashboard_branch_exception_rate}
        >
          <MiniTable
            head={["Filial", "Linhas", "Exceções", "Taxa"]}
            rows={branches.map((b) => [`${b.branch_code} · ${b.branch_name}`, String(b.received), String(b.exceptions), fmtPct(b.exception_rate_pct)])}
          />
        </Insight>
        <Insight
          text={
            topRequester
              ? `Solicitante com mais exceções: ${topRequester.requester} (${topRequester.exceptions} de ${topRequester.received} linhas).`
              : "Nenhuma exceção por solicitante no filtro atual."
          }
          sql={sql.dashboard_requester_exceptions}
        >
          <MiniTable
            head={["Solicitante", "Linhas", "Exceções"]}
            rows={requesters.map((r) => [r.requester, String(r.received), String(r.exceptions)])}
          />
        </Insight>
      </section>
    </div>
  );
}

function fmtPct(v: number | string): string {
  return `${Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
}

function FilterSelect({ name, label, value, options }: { name: string; label: string; value?: string; options: [string, string][] }) {
  return (
    <label className="grid gap-1">
      <span className="text-slate-600">{label}</span>
      <select name={name} defaultValue={value ?? ""} className="max-w-56 rounded border border-slate-300 bg-white p-1.5">
        <option value="">Todos</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

function Kpi({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="text-sm text-slate-600">{label}</div>
      <div className="text-3xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}

// Single-series horizontal bars: one hue, direct value labels, hover tooltip, no legend.
function RejectionBars({ data, total }: { data: ReasonCount[]; total: number }) {
  const max = Math.max(...data.map((d) => d.total));
  return (
    <div className="space-y-0.5 rounded-lg border border-slate-200 bg-white p-4" role="img" aria-label={`Rejeições por motivo, total ${total}`}>
      {data.map((d) => (
        <div key={d.reason} className="group grid grid-cols-[12rem_1fr_3rem] items-center gap-3 py-1 text-sm" title={`${reasonLabel(d.reason)}: ${d.total}`}>
          <span className="truncate text-slate-700">{reasonLabel(d.reason)}</span>
          <div className="h-5">
            <div
              className="h-full rounded-r-[4px] bg-blue-600 transition-opacity group-hover:opacity-80"
              style={{ width: `${(d.total / max) * 100}%` }}
            />
          </div>
          <span className="text-right tabular-nums text-slate-700">{d.total}</span>
        </div>
      ))}
      <p className="pt-2 text-xs text-slate-500">Soma das barras = {total} rejeitadas (mesmo número do indicador).</p>
    </div>
  );
}

function Origin({ sql, also, children }: { sql?: string; also?: string; children?: React.ReactNode }) {
  return (
    <details className="text-xs text-slate-600">
      <summary className="cursor-pointer text-blue-700 hover:underline">ver origem</summary>
      {children}
      {[sql, also].filter(Boolean).map((s, i) => (
        <pre key={i} className="mt-2 overflow-x-auto rounded bg-slate-900 p-3 text-[11px] leading-relaxed text-slate-100">
          {s}
        </pre>
      ))}
    </details>
  );
}

function Insight({ text, sql, children }: { text: string; sql?: string; children?: React.ReactNode }) {
  return (
    <div className="space-y-1 rounded-lg border border-slate-200 bg-white p-4">
      <p>{text}</p>
      <Origin sql={sql}>{children}</Origin>
    </div>
  );
}

function MiniTable({ head, rows }: { head: string[]; rows: string[][] }) {
  if (rows.length === 0) return null;
  return (
    <table className="mt-2 text-xs">
      <thead>
        <tr className="text-left text-slate-500">
          {head.map((h) => (
            <th key={h} className="pr-6">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <td key={j} className="pr-6 tabular-nums">
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
