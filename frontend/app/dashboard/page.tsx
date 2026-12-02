import { connection } from "next/server";
import { Suspense } from "react";

import { rpc, select } from "@/lib/db";
import { reasonLabel } from "@/lib/format";
import type { UploadSummary } from "@/lib/types";

import { StatCard } from "../_components/stat-card";
import { PageHeader, SectionLabel, Skeleton } from "../_components/ui";

// Every number on this page comes from a dashboard_* SQL function (supabase/migrations/004_dashboard.sql).
// To trace a number live, run the same function in the Supabase SQL editor (README: "Como conferir um número").

type Filters = { upload?: string; branch?: string; product?: string; from?: string; to?: string };

type Kpis = { received: number; registered: number; review: number; rejected: number; check_ok: boolean };
type ReasonCount = { reason: string; total: number };
type CategoryDiscount = { category: string; promotions: number; avg_discount_pct: number };
type BranchRate = { branch_code: string; branch_name: string; received: number; exceptions: number; exception_rate_pct: number };
type RequesterExc = { requester: string; received: number; exceptions: number };

export default function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Dashboard" title="Promoções recebidas: o que entrou e o que travou">
        Números calculados direto no banco de dados a cada carregamento. Clique em um card para ver as linhas.
      </PageHeader>
      <Suspense
        fallback={
          <div className="space-y-6">
            <Skeleton className="h-20" />
            <Skeleton className="h-32" />
            <Skeleton className="h-72" />
          </div>
        }
      >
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
  await connection(); // always fresh from the database; never prerendered
  const f = clean(await searchParams);
  const args = {
    p_upload_id: f.upload ? Number(f.upload) : null,
    p_branch: f.branch ?? null,
    p_product: f.product ?? null,
    p_from: f.from ?? null,
    p_to: f.to ?? null,
  };

  const [kpiRows, reasons, categories, branches, requesters, uploads, branchList, productList] = await Promise.all([
    rpc<Kpis[]>("dashboard_kpis", args),
    rpc<ReasonCount[]>("dashboard_rejections_by_reason", args),
    rpc<CategoryDiscount[]>("dashboard_avg_discount_by_category", args),
    rpc<BranchRate[]>("dashboard_branch_exception_rate", args),
    rpc<RequesterExc[]>("dashboard_requester_exceptions", args),
    select<UploadSummary>("v_upload_summary", { select: "upload_id,file_name", order: "upload_id.desc" }),
    select<{ code: string; name: string }>("branches", { select: "code,name", order: "code" }),
    select<{ code: string; description: string }>("products", { select: "code,description", order: "code" }),
  ]);
  const k = kpiRows[0];
  const periodActive = Boolean(f.from || f.to);
  const topBranch = branches[0];
  const topRequester = requesters.find((r) => r.exceptions > 0);

  const listLink = (status: string) => `/resultados?tab=${status}${f.upload ? `&lote=${f.upload}` : ""}`;
  const otherFilters = Boolean(f.branch || f.product || f.from || f.to);

  return (
    <div className="space-y-10">
      <form
        method="get"
        className="grid gap-3 rounded-xl border border-line bg-surface p-4 text-sm sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto_auto_auto] lg:items-end"
      >
        <FilterSelect name="upload" label="Lote" value={f.upload} options={uploads.map((u) => [String(u.upload_id), `#${u.upload_id} · ${u.file_name}`])} />
        <FilterSelect name="branch" label="Filial" value={f.branch} options={branchList.map((b) => [b.code, `${b.code} · ${b.name}`])} />
        <FilterSelect name="product" label="Produto" value={f.product} options={productList.map((p) => [p.code, `${p.code} · ${p.description}`])} />
        <label className="grid gap-1">
          <span className="text-stone-600">De</span>
          <input type="date" name="from" defaultValue={f.from} className="rounded-md border border-stone-300 px-2 py-1.5 font-mono" />
        </label>
        <label className="grid gap-1">
          <span className="text-stone-600">Até</span>
          <input type="date" name="to" defaultValue={f.to} className="rounded-md border border-stone-300 px-2 py-1.5 font-mono" />
        </label>
        <div className="flex gap-2">
          <button className="rounded-md bg-ink px-4 py-2 font-medium text-white hover:bg-stone-700">Filtrar</button>
          <a href="/dashboard" className="rounded-md px-3 py-2 text-stone-600 hover:bg-stone-100">
            Limpar
          </a>
        </div>
      </form>
      {periodActive && (
        <p className="-mt-8 text-xs text-stone-500">
          Filtro de período ativo: entram as linhas cuja promoção se sobrepõe ao período. Linhas sem datas válidas ficam de
          fora.
        </p>
      )}

      <section className="space-y-3">
        <SectionLabel n="01">Resumo</SectionLabel>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Recebidas" value={k.received} index={0} />
          {/* The lists page only filters by batch, so cards link there only when no other filter is set. */}
          <StatCard label="Cadastradas" value={k.registered} status="registered" href={otherFilters ? undefined : listLink("registered")} index={1} />
          <StatCard label="Em revisão" value={k.review} status="review" href={otherFilters ? undefined : listLink("review")} index={2} />
          <StatCard label="Rejeitadas" value={k.rejected} status="rejected" href={otherFilters ? undefined : listLink("rejected")} index={3} />
        </div>
        <p className={`text-xs ${k.check_ok ? "text-stone-500" : "font-medium text-red-700"}`}>
          Conferência: {k.received} = {k.registered} + {k.review} + {k.rejected} {k.check_ok ? "✓" : "— não confere!"}
        </p>
      </section>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <section className="space-y-3">
          <SectionLabel n="02" aside={`${k.rejected} rejeitadas`}>
            Por que as linhas foram rejeitadas
          </SectionLabel>
          {reasons.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line px-6 py-10 text-center text-sm text-stone-500">
              Nenhuma rejeição no filtro atual.
            </p>
          ) : (
            <RejectionBars data={reasons} total={k.rejected} />
          )}
        </section>

        <section className="space-y-3">
          <SectionLabel n="03">Insights</SectionLabel>
          <Insight
            {...(topBranch && topBranch.exceptions > 0
              ? {
                  metric: fmtPct(topBranch.exception_rate_pct),
                  title: `Filial com mais exceções: ${topBranch.branch_code} · ${topBranch.branch_name}`,
                  detail: `${topBranch.exceptions} de ${topBranch.received} linhas foram para revisão ou rejeição (só filiais ativas).`,
                }
              : { title: "Nenhuma exceção em filiais ativas no filtro atual." })}
          >
            <MiniTable
              label="Ver todas as filiais"
              head={["Filial", "Linhas", "Exceções", "Taxa"]}
              rows={branches.map((b) => [`${b.branch_code} · ${b.branch_name}`, String(b.received), String(b.exceptions), fmtPct(b.exception_rate_pct)])}
            />
          </Insight>
          <Insight
            {...(categories.length
              ? {
                  metric: fmtPct(categories[0].avg_discount_pct),
                  title: `Maior desconto médio: ${categories[0].category}`,
                  detail: `Sobre o preço atual, em ${categories[0].promotions} promoções cadastradas.`,
                }
              : { title: "Ainda não há promoções cadastradas no filtro atual." })}
          >
            <MiniTable
              label="Ver todas as categorias"
              head={["Categoria", "Promoções", "Desconto médio"]}
              rows={categories.map((c) => [c.category, String(c.promotions), fmtPct(c.avg_discount_pct)])}
            />
          </Insight>
          <Insight
            {...(topRequester
              ? {
                  metric: String(topRequester.exceptions),
                  title: `Solicitante com mais exceções: ${topRequester.requester}`,
                  detail: `${topRequester.exceptions} de ${topRequester.received} linhas enviadas foram para revisão ou rejeição.`,
                }
              : { title: "Nenhuma exceção por solicitante no filtro atual." })}
          >
            <MiniTable
              label="Ver todos os solicitantes"
              head={["Solicitante", "Linhas", "Exceções"]}
              rows={requesters.map((r) => [r.requester, String(r.received), String(r.exceptions)])}
            />
          </Insight>
        </section>
      </div>

      <footer className="border-t border-line pt-4 text-xs text-stone-500">
        Os números são recalculados direto no banco de dados a cada carregamento da página.
      </footer>
    </div>
  );
}

function fmtPct(v: number | string): string {
  return `${Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
}

function FilterSelect({ name, label, value, options }: { name: string; label: string; value?: string; options: [string, string][] }) {
  return (
    <label className="grid gap-1">
      <span className="text-stone-600">{label}</span>
      <select name={name} defaultValue={value ?? ""} className="w-full rounded-md border border-stone-300 bg-surface px-2 py-1.5">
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

// Single-series horizontal bars: one hue (red = rejected, same as the KPI card), direct value labels, no legend.
function RejectionBars({ data, total }: { data: ReasonCount[]; total: number }) {
  const max = Math.max(...data.map((d) => d.total));
  return (
    <figure className="rounded-xl border border-line bg-surface p-4" aria-label={`Rejeições por motivo principal, total ${total}`}>
      <ul className="space-y-1.5">
        {data.map((d, i) => (
          <li key={d.reason} className="grid grid-cols-[minmax(0,11rem)_1fr_2.5rem] items-center gap-3 text-sm" title={`${reasonLabel(d.reason)}: ${d.total}`}>
            <span className="truncate text-stone-700">{reasonLabel(d.reason)}</span>
            <span className="h-4 rounded-sm bg-stone-100">
              <span
                className="block h-full origin-left animate-rise rounded-sm bg-red-600/85"
                style={{ width: `${(d.total / max) * 100}%`, animationDelay: `${i * 30}ms` }}
              />
            </span>
            <span className="text-right font-mono tabular-nums text-ink">{d.total}</span>
          </li>
        ))}
      </ul>
      <figcaption className="mt-3 text-xs text-stone-500">
        Soma das barras = <span className="font-mono">{total}</span> rejeitadas, o mesmo número do resumo.
      </figcaption>
    </figure>
  );
}

function Insight({
  metric,
  title,
  detail,
  children,
}: {
  metric?: string;
  title: string;
  detail?: string;
  children?: React.ReactNode;
}) {
  return (
    <article className="space-y-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex items-start gap-4">
        {metric && <div className="w-24 shrink-0 text-3xl font-semibold tracking-tight tabular-nums text-ink">{metric}</div>}
        <div className="space-y-0.5 pt-0.5">
          <h3 className="font-medium text-ink">{title}</h3>
          {detail && <p className="text-sm text-stone-600">{detail}</p>}
        </div>
      </div>
      {children}
    </article>
  );
}

// Full ranking behind an insight (business data, not code), collapsed by default.
function MiniTable({ label, head, rows }: { label: string; head: string[]; rows: string[][] }) {
  if (rows.length <= 1) return null;
  return (
    <details className="group text-xs text-stone-600">
      <summary className="inline-flex items-center gap-1 font-medium hover:text-ink">
        <span aria-hidden className="font-mono transition-transform group-open:rotate-90">›</span>
        {label}
      </summary>
      <div className="mt-2 overflow-x-auto rounded-md border border-line">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-line bg-stone-50 text-left text-stone-500">
              {head.map((h, j) => (
                <th key={h} className={`px-3 py-1.5 font-medium ${j > 0 ? "text-right" : ""}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-stone-100 first:border-t-0">
                {r.map((c, j) => (
                  <td key={j} className={`px-3 py-1.5 ${j > 0 ? "text-right tabular-nums" : "text-stone-700"}`}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
