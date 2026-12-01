import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { select } from "@/lib/db";
import { dateBR, dateTimeBR, todayRecife } from "@/lib/format";
import type { UploadSummary } from "@/lib/types";

import { UploadForm } from "./upload-form";

export default function Home() {
  return (
    <div className="space-y-10">
      <section className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Enviar planilha de promoções</h1>
        <p className="max-w-2xl text-slate-600">
          Cada linha é classificada como <strong>cadastrada</strong>, <strong>em revisão</strong> ou{" "}
          <strong>rejeitada</strong>, sempre com o motivo. A data de recebimento é usada para saber se uma promoção já
          terminou (para o arquivo de exemplo, use 30/11/2026).
        </p>
      </section>
      <Suspense fallback={<div className="h-28 animate-pulse rounded-lg bg-slate-100" />}>
        <FormWithToday />
      </Suspense>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Lotes recentes</h2>
        <Suspense fallback={<p className="text-sm text-slate-500">Carregando…</p>}>
          <RecentUploads />
        </Suspense>
      </section>
    </div>
  );
}

async function FormWithToday() {
  await connection(); // "today" is per request, in America/Recife
  return <UploadForm today={todayRecife()} />;
}

async function RecentUploads() {
  await connection();
  let uploads: UploadSummary[];
  try {
    uploads = await select<UploadSummary>("v_upload_summary", { select: "*", order: "upload_id.desc", limit: "10" });
  } catch (err) {
    console.error(err);
    return <p className="text-sm text-red-700">Não foi possível carregar os lotes.</p>;
  }
  if (uploads.length === 0) return <p className="text-sm text-slate-500">Nenhum lote enviado ainda.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-left text-slate-600">
          <tr>
            <th className="px-4 py-2">Lote</th>
            <th className="px-4 py-2">Arquivo</th>
            <th className="px-4 py-2">Recebido em</th>
            <th className="px-4 py-2">Enviado</th>
            <th className="px-4 py-2 text-right">Linhas</th>
            <th className="px-4 py-2 text-right">Cadastradas</th>
            <th className="px-4 py-2 text-right">Em revisão</th>
            <th className="px-4 py-2 text-right">Rejeitadas</th>
          </tr>
        </thead>
        <tbody>
          {uploads.map((u) => (
            <tr key={u.upload_id} className="border-t border-slate-100">
              <td className="px-4 py-2">
                <Link href={`/lotes/${u.upload_id}`} className="font-medium text-blue-700 hover:underline">
                  #{u.upload_id}
                </Link>
              </td>
              <td className="px-4 py-2">{u.file_name}</td>
              <td className="px-4 py-2">{dateBR(u.received_on)}</td>
              <td className="px-4 py-2">{dateTimeBR(u.uploaded_at)}</td>
              <td className="px-4 py-2 text-right tabular-nums">{u.received}</td>
              <td className="px-4 py-2 text-right tabular-nums">{u.registered}</td>
              <td className="px-4 py-2 text-right tabular-nums">{u.review}</td>
              <td className="px-4 py-2 text-right tabular-nums">{u.rejected}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
