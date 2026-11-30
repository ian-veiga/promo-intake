"use client";

import { useEffect, useState } from "react";

type Status = "verificando" | "online" | "fora do ar";

// Calls FastAPI from the browser through the /svc/api rewrite (same path /process will use).
export function BackendStatus() {
  const [status, setStatus] = useState<Status>("verificando");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/svc/api/health", { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        const body: unknown = await res.json();
        const ok =
          res.ok &&
          typeof body === "object" &&
          body !== null &&
          (body as { status?: unknown }).status === "ok";
        setStatus(ok ? "online" : "fora do ar");
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        console.error("Falha ao consultar /svc/api/health", err);
        setStatus("fora do ar");
      });
    return () => controller.abort();
  }, []);

  const color =
    status === "online"
      ? "bg-emerald-500"
      : status === "fora do ar"
        ? "bg-red-500"
        : "bg-amber-400";

  return (
    <p className="flex items-center gap-2 text-sm text-slate-600">
      <span className={`inline-block h-2.5 w-2.5 rounded-full ${color}`} aria-hidden />
      Serviço de validação: <strong className="font-medium">{status}</strong>
    </p>
  );
}
