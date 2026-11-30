import { BackendStatus } from "./backend-status";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-4 px-6">
      <h1 className="text-3xl font-semibold tracking-tight">Promo Intake</h1>
      <p className="text-slate-700">
        Envio da planilha semanal de promoções: cada linha é classificada como
        cadastrada, em revisão ou rejeitada, sempre com o motivo.
      </p>
      <BackendStatus />
    </main>
  );
}
