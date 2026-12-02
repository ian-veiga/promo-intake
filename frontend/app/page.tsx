import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { select } from "@/lib/db";
import { dateBR, dateTimeBR, todayRecife } from "@/lib/format";
import { STATUS, STATUS_ORDER } from "@/lib/status";
import type { UploadSummary } from "@/lib/types";

import { PageHeader, Panel, SectionLabel, Skeleton } from "./_components/ui";
import { UploadForm } from "./upload-form";

const OUTCOMES = [
  { status: "registered", text: "Tudo certo: vai direto para a tabela do ERP." },
  { status: "review", text: "Dá para cadastrar, mas há risco. Uma pessoa aprova ou rejeita." },
  { status: "rejected", text: "Impossível cadastrar como veio. O motivo diz o que corrigir." },
] as const;

export default function Home() {
  return (
    <div className="space-y-12">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-6">
          <PageHeader eyebrow="Passo 1" title="Enviar planilha de promoções">
            Envie o CSV do time comercial. Cada linha é conferida contra o cadastro de produtos e filiais e cai em uma de
            três listas, sempre com o motivo. A data de recebimento decide o que já terminou (para o arquivo de exemplo,
            use 30/11/2026).
          </PageHeader>
          <Suspense fallback={<Skeleton className="h-52" />}>
            <FormWithToday />
          </Suspense>
        </div>

        <aside className="space-y-3 lg:pt-8">
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-stone-500">O que acontece com cada linha</p>
          <ul className="space-y-2">
            {OUTCOMES.map((o) => (
              <li key={o.status} className={`rounded-lg border p-3 text-sm ${STATUS[o.status].box}`}>
                <p className={`flex items-center gap-2 font-medium ${STATUS[o.status].text}`}>
                  <span aria-hidden className={`size-2 rounded-full ${STATUS[o.status].dot}`} />
                  {STATUS[o.status].label}
                </p>
                <p className="mt-1 text-stone-700">{o.text}</p>
              </li>
            ))}
          </ul>
        </aside>
      </div>

      <section className="space-y-4">
        <SectionLabel n="Passo 2" aside={<Link href="/resultados" className="hover:text-ink">Ver todos os resultados →</Link>}>
          Lotes enviados
        </SectionLabel>
        <Suspense fallback={<Skeleton className="h-32" />}>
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
    return <p className="text-sm text-red-700">Não foi possível carregar os lotes. Recarregue a página.</p>;
  }
  if (uploads.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-line px-6 py-10 text-center text-sm text-stone-500">
        Nenhum lote enviado ainda. Envie a primeira planilha acima.
      </p>
    );
  }
  return (
    <Panel className="divide-y divide-line">
      {uploads.map((u) => (
        <div key={u.upload_id} className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 text-sm">
          <Link href={`/lotes/${u.upload_id}`} className="group min-w-0 flex-1">
            <span className="font-mono text-xs text-stone-500">Lote #{u.upload_id}</span>
            <span className="block truncate font-medium text-ink group-hover:underline">{u.file_name}</span>
            <span className="block text-xs text-stone-500">
              recebido {dateBR(u.received_on)} · enviado {dateTimeBR(u.uploaded_at)} ·{" "}
              <span className="font-mono">{u.received}</span> linhas
            </span>
          </Link>
          <div className="flex flex-wrap gap-2">
            {STATUS_ORDER.map((status) => (
              <Link
                key={status}
                href={`/lotes/${u.upload_id}?tab=${status}`}
                className={`flex items-center gap-2 rounded-md px-3 py-2 text-xs font-medium ring-1 ring-inset transition-opacity hover:opacity-80 ${STATUS[status].chip}`}
              >
                {STATUS[status].label}
                <span className="font-mono tabular-nums">{u[status]}</span>
              </Link>
            ))}
          </div>
        </div>
      ))}
    </Panel>
  );
}
