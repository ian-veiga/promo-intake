"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { dateBR, money, reasonLabel } from "@/lib/format";
import type { ReceivedRow, Status } from "@/lib/types";

const TABS: { status: Status; label: string }[] = [
  { status: "registered", label: "Cadastradas" },
  { status: "review", label: "Em revisão" },
  { status: "rejected", label: "Rejeitadas" },
];

const ACCENT: Record<Status, { border: string; chip: string; dot: string }> = {
  registered: { border: "border-l-emerald-400", chip: "bg-emerald-50 text-emerald-800", dot: "bg-emerald-500" },
  review: { border: "border-l-amber-400", chip: "bg-amber-100 text-amber-900", dot: "bg-amber-500" },
  rejected: { border: "border-l-red-400", chip: "bg-red-100 text-red-800", dot: "bg-red-500" },
};

export function RowsTabs({ rows }: { rows: ReceivedRow[] }) {
  const [tab, setTab] = useState<Status>(rows.some((r) => r.status === "review") ? "review" : "registered");
  const visible = rows.filter((r) => r.status === tab);

  return (
    <section className="space-y-3">
      <div role="tablist" className="flex gap-1 border-b border-slate-200">
        {TABS.map((t) => {
          const n = rows.filter((r) => r.status === t.status).length;
          return (
            <button
              key={t.status}
              role="tab"
              aria-selected={tab === t.status}
              onClick={() => setTab(t.status)}
              className={`-mb-px border-b-2 px-4 py-2 text-sm ${
                tab === t.status ? "border-slate-900 font-medium" : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              <span aria-hidden className={`mr-2 inline-block size-2 rounded-full ${ACCENT[t.status].dot}`} />
              {t.label} <span className="tabular-nums text-slate-400">({n})</span>
            </button>
          );
        })}
      </div>
      {visible.length === 0 ? (
        <p className="py-6 text-sm text-slate-500">Nenhuma linha nesta aba.</p>
      ) : (
        <ul className="space-y-2">
          {visible.map((row) => (
            <RowCard key={row.id} row={row} />
          ))}
        </ul>
      )}
    </section>
  );
}

function RowCard({ row }: { row: ReceivedRow }) {
  const [open, setOpen] = useState(false);
  const primary = row.row_reasons[0];
  const explanation = primary?.ai_explanation;
  const product = row.product_code ?? (row.suggested_product_code ? `${row.suggested_product_code} (sugerido)` : "—");

  return (
    <li className={`rounded-lg border border-l-4 border-slate-200 bg-white p-4 text-sm ${ACCENT[row.status].border}`}>
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
        <span className="font-mono font-medium">{row.source_row_id ?? `linha ${row.line_number}`}</span>
        <span>
          {product} · {row.description ?? row.raw.descricao_produto ?? "—"}
        </span>
        <span>Filial {row.branch_code ?? "—"}</span>
        <span className="tabular-nums">{row.promo_price !== null ? money(row.promo_price) : row.raw.preco_promocional || "—"}</span>
        <span>
          {dateBR(row.start_date)} → {dateBR(row.end_date)}
        </span>
        <span className="text-slate-500">{row.requester ?? "—"}</span>
        {row.decided_by === "human" && (
          <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">decidido na revisão</span>
        )}
      </div>

      {primary && (
        <div className="mt-2 space-y-1">
          <p>
            <span className={`mr-2 rounded px-2 py-0.5 text-xs font-medium ${ACCENT[row.status].chip}`}>
              {reasonLabel(primary.code)}
            </span>
            {primary.message}
          </p>
          {explanation && <p className="text-slate-600">💬 {explanation}</p>}
        </div>
      )}
      {row.decision_note && <p className="mt-1 text-slate-600">Nota da revisão: {row.decision_note}</p>}

      {(row.row_reasons.length > 1 || row.normalization_notes.length > 0) && (
        <button onClick={() => setOpen(!open)} className="mt-2 text-xs text-blue-700 hover:underline">
          {open ? "Ocultar detalhes" : `Ver detalhes (${row.row_reasons.length} motivo(s), ${row.normalization_notes.length} ajuste(s))`}
        </button>
      )}
      {open && (
        <div className="mt-2 space-y-2 border-t border-slate-100 pt-2 text-xs">
          {row.row_reasons.length > 0 && (
            <ul className="space-y-1">
              {row.row_reasons.map((r, i) => (
                <li key={i}>
                  <span className={r.severity === "reject" ? "text-red-700" : "text-amber-700"}>
                    {r.severity === "reject" ? "Rejeição" : "Revisão"}
                  </span>{" "}
                  · {r.message}
                </li>
              ))}
            </ul>
          )}
          {row.normalization_notes.length > 0 && (
            <ul className="text-slate-500">
              {row.normalization_notes.map((n, i) => (
                <li key={i}>Ajuste de formato: {n}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {row.status === "review" && <ReviewActions rowId={row.id} />}
    </li>
  );
}

function ReviewActions({ rowId }: { rowId: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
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
      router.refresh();
    } catch (err) {
      console.error(err);
      setError("Não foi possível conectar. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap gap-2">
        <button
          disabled={busy}
          onClick={() => void act("approve")}
          className="rounded bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-600 disabled:opacity-50"
        >
          Aprovar
        </button>
        {!rejecting ? (
          <button
            disabled={busy}
            onClick={() => setRejecting(true)}
            className="rounded border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
          >
            Rejeitar
          </button>
        ) : (
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void act("reject");
            }}
          >
            <input
              autoFocus
              required
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Motivo da rejeição (obrigatório)"
              className="w-72 rounded border border-slate-300 px-2 py-1 text-xs"
            />
            <button
              disabled={busy || !note.trim()}
              className="rounded bg-red-700 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
            >
              Confirmar rejeição
            </button>
            <button type="button" onClick={() => setRejecting(false)} className="px-2 text-xs text-slate-600">
              Cancelar
            </button>
          </form>
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
