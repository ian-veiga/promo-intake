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
        className="grid gap-4 rounded-lg border border-slate-200 bg-white p-6 sm:grid-cols-[1fr_auto_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Planilha (.csv, até 2 MB)</span>
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setState({ kind: "idle" });
            }}
            className="rounded border border-slate-300 p-2 text-sm file:mr-3 file:rounded file:border-0 file:bg-slate-100 file:px-3 file:py-1"
          />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Data de recebimento</span>
          <input
            type="date"
            value={receivedOn}
            onChange={(e) => setReceivedOn(e.target.value)}
            required
            className="rounded border border-slate-300 p-2"
          />
        </label>
        <button
          type="submit"
          disabled={sending}
          className="rounded bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50"
        >
          {sending ? "Processando…" : "Enviar"}
        </button>
      </form>

      {state.kind === "error" && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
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
    <section className="space-y-4 rounded-lg border border-amber-200 bg-amber-50 p-6">
      <div>
        <h2 className="font-semibold">Confirme as colunas</h2>
        <p className="text-sm text-slate-700">{data.message} Indique o que cada coluna contém. Nada é gravado antes da confirmação.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-slate-600">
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
                <td className="py-2 pr-4 text-slate-600">
                  {data.preview.map((row) => row[col]).filter(Boolean).join(" · ") || "—"}
                </td>
                <td className="py-2">
                  <select
                    value={draft[header] ?? "ignore"}
                    onChange={(e) => onChange({ ...draft, [header]: e.target.value })}
                    className="rounded border border-slate-300 bg-white p-1"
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
          className="rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          Confirmar e processar
        </button>
        <button type="button" onClick={onCancel} className="rounded px-4 py-2 text-sm text-slate-700 hover:bg-amber-100">
          Cancelar
        </button>
      </div>
    </section>
  );
}
