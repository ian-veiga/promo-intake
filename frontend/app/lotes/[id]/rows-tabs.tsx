"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { SparkIcon } from "@/app/_components/ui";
import { dateBR, money, reasonLabel } from "@/lib/format";
import { STATUS, STATUS_ORDER } from "@/lib/status";
import type { Product, ReceivedRow, Status } from "@/lib/types";

import { AiReadOrigin, ExplanationOrigin, PriceLine } from "./row-details";

type Props = {
  rows: ReceivedRow[];
  initialTab?: Status;
  showUpload?: boolean; // results page: rows from several batches, so each card links to its batch
  products: Record<string, Product>; // catalog, for the price/cost comparison on each card
};

type Notice = { text: string; href?: string; linkText?: string };

// Reasons where approving means registering a price that is risky for the margin: ask twice.
const RISKY = new Set(["price_below_cost", "deep_discount"]);

export function RowsTabs({ rows, initialTab, showUpload = false, products }: Props) {
  const [notice, setNotice] = useState<Notice | null>(null);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);
  const [tab, setTab] = useState<Status>(
    initialTab ?? (rows.some((r) => r.status === "review") ? "review" : "registered"),
  );
  const visible = rows.filter((r) => r.status === tab);

  function select(status: Status) {
    setTab(status);
    // Keep the tab in the URL (deep link, back button) without a server round trip.
    const params = new URLSearchParams(window.location.search);
    params.set("tab", status);
    window.history.replaceState(null, "", `?${params.toString()}`);
  }

  return (
    <section className="space-y-4">
      <div role="tablist" aria-label="Situação das linhas" className="flex flex-wrap gap-2">
        {STATUS_ORDER.map((status) => {
          const n = rows.filter((r) => r.status === status).length;
          const active = tab === status;
          return (
            <button
              key={status}
              role="tab"
              id={`tab-${status}`}
              aria-selected={active}
              aria-controls="painel-linhas"
              onClick={() => select(status)}
              className={`flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm transition-colors ${
                active ? "border-ink bg-ink text-white" : "border-line bg-surface text-stone-700 hover:border-stone-400"
              }`}
            >
              <span aria-hidden className={`size-2 rounded-full ${STATUS[status].dot}`} />
              <span className={active ? "font-medium" : ""}>{STATUS[status].label}</span>
              <span className={`font-mono tabular-nums ${active ? "text-stone-300" : "text-stone-400"}`}>{n}</span>
            </button>
          );
        })}
      </div>

      <div id="painel-linhas" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {visible.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-6 py-10 text-center text-sm text-stone-500">
            Nenhuma linha {STATUS[tab].singular} {showUpload ? "no filtro atual" : "neste lote"}.
          </p>
        ) : (
          <ul className="space-y-2">
            {visible.map((row) => (
              <RowCard key={row.id} row={row} showUpload={showUpload} products={products} onDecided={setNotice} />
            ))}
          </ul>
        )}
      </div>

      {/* Confirms a decision: the card leaves the review list, so say where the row went. */}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-30 flex justify-center px-4">
        {notice && (
          <p className="pointer-events-auto flex animate-rise items-center gap-3 rounded-lg bg-ink px-4 py-3 text-sm text-white shadow-lg">
            <span>{notice.text}</span>
            {notice.href && (
              <Link href={notice.href} className="font-medium underline underline-offset-2">
                {notice.linkText}
              </Link>
            )}
            <button onClick={() => setNotice(null)} aria-label="Fechar aviso" className="pl-1 text-stone-400 hover:text-white">
              ×
            </button>
          </p>
        )}
      </div>
    </section>
  );
}

function RowCard({
  row,
  showUpload,
  products,
  onDecided,
}: {
  row: ReceivedRow;
  showUpload: boolean;
  products: Record<string, Product>;
  onDecided: (n: Notice) => void;
}) {
  const [open, setOpen] = useState(false);
  const primary = row.row_reasons[0];
  const explanation = primary?.ai_explanation;
  const tone = STATUS[row.status];
  const price = row.promo_price !== null ? money(row.promo_price) : row.raw.preco_promocional || "—";
  const product = products[row.product_code ?? row.suggested_product_code ?? ""];
  const label = row.source_row_id ?? `linha ${row.line_number}`;

  return (
    <li className={`rounded-lg border border-l-4 border-line bg-surface p-4 text-sm ${tone.border}`}>
      <div className="grid gap-x-6 gap-y-2 md:grid-cols-[7rem_minmax(0,1fr)_auto]">
        <div className="font-mono text-xs leading-5 text-stone-500">
          <div className="text-sm font-medium text-ink">{label}</div>
          {showUpload && (
            <Link href={`/lotes/${row.upload_id}`} className="underline decoration-stone-300 underline-offset-2 hover:text-ink">
              lote #{row.upload_id}
            </Link>
          )}
        </div>

        <div className="min-w-0">
          <p className="font-medium text-ink">
            <span className="font-mono text-stone-500">
              {row.product_code ?? (row.suggested_product_code ? `${row.suggested_product_code}?` : "—")}
            </span>{" "}
            {row.description ?? row.raw.descricao_produto ?? "—"}
          </p>
          <p className="mt-0.5 text-stone-600">
            Filial <span className="font-mono">{row.branch_code ?? "—"}</span>
            <span className="mx-2 text-stone-300">·</span>
            {dateBR(row.start_date)} → {dateBR(row.end_date)}
            <span className="mx-2 text-stone-300">·</span>
            {row.requester ?? "—"}
          </p>
        </div>

        <div className="flex items-start gap-2 md:justify-end">
          <span className="text-base font-semibold tabular-nums text-ink">{price}</span>
          {row.decided_by === "human" && (
            <span className="rounded bg-stone-100 px-2 py-0.5 text-xs text-stone-600">decidido na revisão</span>
          )}
        </div>
      </div>

      {row.suggested_product_code && !row.product_code && (
        <p className="mt-2 text-stone-600">
          Código sugerido pela descrição: <span className="font-mono font-medium text-ink">{row.suggested_product_code}</span>
        </p>
      )}

      {primary && (
        <div className="mt-3 space-y-2">
          <p className="flex flex-wrap items-baseline gap-2">
            <span className={`rounded px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${tone.chip}`}>
              {reasonLabel(primary.code)}
            </span>
            <span className="text-stone-800">{primary.message}</span>
          </p>
          {primary.code === "ai_read_value" && <AiReadOrigin reason={primary} />}
          {explanation && (
            <div className="rounded-md bg-stone-50 px-3 py-2 text-stone-700">
              <p className="flex gap-2">
                <SparkIcon className="mt-0.5 size-4 shrink-0 text-stone-500" />
                <span>
                  <span className="mr-1.5 rounded bg-stone-200 px-1.5 py-0.5 text-[11px] font-medium text-stone-700">IA</span>
                  {explanation}
                </span>
              </p>
              <ExplanationOrigin row={row} />
            </div>
          )}
        </div>
      )}
      {row.status !== "registered" && <PriceLine row={row} product={product} />}
      {row.decision_note && <p className="mt-2 text-stone-600">Nota da revisão: {row.decision_note}</p>}

      {(row.row_reasons.length > 1 || row.normalization_notes.length > 0) && (
        <button
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="mt-3 text-xs font-medium text-stone-600 underline decoration-stone-300 underline-offset-2 hover:text-ink"
        >
          {open
            ? "Ocultar detalhes"
            : `Ver detalhes (${row.row_reasons.length} motivo(s), ${row.normalization_notes.length} ajuste(s) de formato)`}
        </button>
      )}
      {open && (
        <div className="mt-2 space-y-2 border-t border-line pt-2 text-xs">
          {row.row_reasons.length > 0 && (
            <ul className="space-y-1">
              {row.row_reasons.map((r, i) => (
                <li key={i}>
                  <span className={r.severity === "reject" ? "font-medium text-red-700" : "font-medium text-amber-800"}>
                    {r.severity === "reject" ? "Rejeição" : "Revisão"}
                  </span>{" "}
                  · {r.message}
                </li>
              ))}
            </ul>
          )}
          {row.normalization_notes.length > 0 && (
            <ul className="text-stone-500">
              {row.normalization_notes.map((n, i) => (
                <li key={i}>Ajuste de formato: {n}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {row.status === "review" && (
        <ReviewActions
          rowId={row.id}
          label={label}
          risky={row.row_reasons.some((r) => RISKY.has(r.code))}
          riskSummary={product && row.promo_price !== null ? `${money(row.promo_price)} (custo ${money(product.cost)}, preço atual ${money(product.current_price)})` : price}
          onDecided={onDecided}
        />
      )}
    </li>
  );
}

function ReviewActions({
  rowId,
  label,
  risky,
  riskSummary,
  onDecided,
}: {
  rowId: number;
  label: string;
  risky: boolean;
  riskSummary: string;
  onDecided: (n: Notice) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"idle" | "confirm-approve" | "reject">("idle");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function act(action: "approve" | "reject") {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/rows/${rowId}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: note.trim() || null }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(typeof data.message === "string" ? data.message : "Não foi possível concluir a ação.");
        return;
      }
      onDecided(
        action === "approve"
          ? { text: `${label} cadastrada no ERP.`, href: "/vigentes", linkText: "Ver promoções no ERP" }
          : { text: `${label} rejeitada. O motivo ficou registrado.` },
      );
      router.refresh();
    } catch (err) {
      console.error(err);
      setError("Não foi possível conectar. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 space-y-2 border-t border-line pt-3">
      {mode === "idle" && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            disabled={busy}
            onClick={() => (risky ? setMode("confirm-approve") : void act("approve"))}
            className="rounded-md bg-emerald-700 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {busy ? "Salvando…" : "Aprovar e cadastrar"}
          </button>
          <button
            disabled={busy}
            onClick={() => setMode("reject")}
            className="rounded-md border border-red-300 bg-surface px-4 py-2 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
          >
            Rejeitar
          </button>
        </div>
      )}

      {mode === "confirm-approve" && (
        <div role="alertdialog" aria-label="Confirmar cadastro" className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs">
          <p className="text-amber-900">
            <strong>Confirme o preço:</strong> cadastrar no ERP por {riskSummary}? Isso não pode ser desfeito por aqui.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              autoFocus
              disabled={busy}
              onClick={() => void act("approve")}
              className="rounded-md bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {busy ? "Salvando…" : "Sim, cadastrar"}
            </button>
            <button type="button" onClick={() => setMode("idle")} className="rounded-md px-3 py-2 text-stone-700 hover:bg-amber-100">
              Voltar
            </button>
          </div>
        </div>
      )}

      {mode === "reject" && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act("reject");
          }}
        >
          <label className="sr-only" htmlFor={`nota-${rowId}`}>
            Motivo da rejeição
          </label>
          <input
            id={`nota-${rowId}`}
            autoFocus
            required
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Motivo da rejeição (obrigatório)"
            className="w-72 rounded-md border border-stone-300 bg-surface px-3 py-2 text-xs"
          />
          <button
            disabled={busy || !note.trim()}
            className="rounded-md bg-red-700 px-4 py-2 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-50"
          >
            {busy ? "Salvando…" : "Confirmar rejeição"}
          </button>
          <button type="button" onClick={() => setMode("idle")} className="px-2 py-2 text-xs text-stone-600 hover:text-ink">
            Cancelar
          </button>
        </form>
      )}

      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
