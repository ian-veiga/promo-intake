"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type MappingNeeded = {
  headers: string[];
  mapping: Record<string, string>;
  fields: Record<string, string>;
  required: string[];
  preview: string[][];
  message: string;
};

type State =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "error"; message: string; uploadId?: number }
  | { kind: "mapping"; data: MappingNeeded; draft: Record<string, string> };

export function UploadForm({ today }: { today: string }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [receivedOn, setReceivedOn] = useState(today);
  const [state, setState] = useState<State>({ kind: "idle" });
  const [dragging, setDragging] = useState(false);

  function pick(next: File | null) {
    setFile(next);
    setState({ kind: "idle" });
  }

  async function send(mapping?: Record<string, string>) {
    if (!file) {
      setState({ kind: "error", message: "Escolha um arquivo .csv." });
      return;
    }
    setState({ kind: "sending" });
    const body = new FormData();
    body.append("file", file);
    body.append("received_on", receivedOn);
    if (mapping) body.append("mapping", JSON.stringify(mapping));

    let res: Response;
    let data: Record<string, unknown>;
    try {
      res = await fetch("/svc/api/process", { method: "POST", body });
      data = await res.json();
    } catch (err) {
      console.error("upload failed", err);
      setState({ kind: "error", message: "Não foi possível enviar o arquivo. Verifique a conexão e tente de novo." });
      return;
    }

    if (res.ok && typeof data.upload_id === "number") {
      router.push(`/lotes/${data.upload_id}`);
      return;
    }
    if (data.error === "missing_columns" || data.error === "needs_confirmation") {
      const needed = data as unknown as MappingNeeded;
      setState({ kind: "mapping", data: needed, draft: { ...needed.mapping } });
      return;
    }
    setState({
      kind: "error",
      message: typeof data.message === "string" ? data.message : "Erro inesperado ao processar o arquivo.",
      uploadId: typeof data.upload_id === "number" ? data.upload_id : undefined,
    });
  }

  const sending = state.kind === "sending";

  return (
    <div className="space-y-6">
      <form
        className="space-y-4 rounded-xl border border-line bg-surface p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <label
          htmlFor="arquivo"
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            pick(e.dataTransfer.files?.[0] ?? null);
          }}
          className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed px-6 py-8 text-center transition-colors ${
            dragging ? "border-ink bg-stone-50" : file ? "border-emerald-400 bg-emerald-50/50" : "border-stone-300 hover:border-stone-500"
          }`}
        >
          {file ? (
            <>
              <span className="font-mono text-sm font-medium text-ink">{file.name}</span>
              <span className="text-xs text-stone-500">{(file.size / 1024).toFixed(1)} KB · clique para trocar</span>
            </>
          ) : (
            <>
              <span className="font-medium text-ink">Arraste o arquivo .csv aqui ou clique para escolher</span>
              <span className="text-xs text-stone-500">Até 2 MB · separador ; , ou tabulação · colunas com nomes diferentes são aceitas</span>
            </>
          )}
          <input
            id="arquivo"
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => pick(e.target.files?.[0] ?? null)}
            className="sr-only"
          />
        </label>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <label className="grid gap-1 text-sm">
            <span className="font-medium text-ink">Data de recebimento</span>
            <span className="text-xs text-stone-500">
              Define quais promoções já terminaram. Arquivo de exemplo: 30/11/2026.
            </span>
            <input
              type="date"
              value={receivedOn}
              onChange={(e) => setReceivedOn(e.target.value)}
              required
              className="rounded-md border border-stone-300 bg-surface px-3 py-2 font-mono"
            />
          </label>
          <button
            type="submit"
            disabled={sending}
            className="rounded-md bg-ink px-6 py-2.5 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50"
          >
            {sending ? "Processando…" : "Enviar e validar"}
          </button>
        </div>
      </form>

      {state.kind === "error" && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {state.message}
          {state.uploadId !== undefined && (
            <>
              {" "}
              <a className="font-medium underline" href={`/lotes/${state.uploadId}`}>
                Ver o lote já processado
              </a>
            </>
          )}
        </div>
      )}

      {state.kind === "mapping" && (
        <MappingPanel
          data={state.data}
          draft={state.draft}
          onChange={(draft) => setState({ ...state, draft })}
          onConfirm={() => void send(state.draft)}
          onCancel={() => setState({ kind: "idle" })}
        />
      )}
    </div>
  );
}

function MappingPanel({
  data,
  draft,
  onChange,
  onConfirm,
  onCancel,
}: {
  data: MappingNeeded;
  draft: Record<string, string>;
  onChange: (d: Record<string, string>) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const used = Object.values(draft).filter((f) => f !== "ignore");
  const missing = data.required.filter((f) => !used.includes(f));
  const repeated = used.filter((f, i) => used.indexOf(f) !== i);
  const valid = missing.length === 0 && repeated.length === 0;

  return (
    <section className="space-y-4 rounded-xl border border-amber-200 bg-amber-50 p-6">
      <div>
        <h2 className="font-semibold">Confirme as colunas</h2>
        <p className="text-sm text-stone-700">{data.message} Indique o que cada coluna contém. Nada é gravado antes da confirmação.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-stone-600">
            <tr>
              <th className="py-2 pr-4">Coluna enviada</th>
              <th className="py-2 pr-4">Exemplos</th>
              <th className="py-2">Campo</th>
            </tr>
          </thead>
          <tbody>
            {data.headers.map((header, col) => (
              <tr key={header} className="border-t border-amber-200">
                <td className="py-2 pr-4 font-medium">{header}</td>
                <td className="py-2 pr-4 text-stone-600">
                  {data.preview.map((row) => row[col]).filter(Boolean).join(" · ") || "—"}
                </td>
                <td className="py-2">
                  <select
                    value={draft[header] ?? "ignore"}
                    onChange={(e) => onChange({ ...draft, [header]: e.target.value })}
                    className="rounded border border-stone-300 bg-white p-1"
                  >
                    <option value="ignore">Ignorar</option>
                    {Object.entries(data.fields).map(([field, label]) => (
                      <option key={field} value={field}>
                        {label}
                        {data.required.includes(field) ? " *" : ""}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!valid && (
        <p className="text-sm text-amber-900">
          {missing.length > 0 && <>Faltam: {missing.map((f) => data.fields[f]).join(", ")}. </>}
          {repeated.length > 0 && <>Cada campo só pode ser usado uma vez.</>}
        </p>
      )}
      <div className="flex gap-3">
        <button
          type="button"
          disabled={!valid}
          onClick={onConfirm}
          className="rounded-md bg-ink px-4 py-2 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50"
        >
          Confirmar e processar
        </button>
        <button type="button" onClick={onCancel} className="rounded px-4 py-2 text-sm text-stone-700 hover:bg-amber-100">
          Cancelar
        </button>
      </div>
    </section>
  );
}
