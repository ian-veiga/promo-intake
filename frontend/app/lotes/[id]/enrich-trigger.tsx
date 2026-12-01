"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

// After the lists are shown, ask the backend for AI explanations (SPEC §5.6).
// Best effort: if it fails or AI is not configured, the fixed messages stay.
export function EnrichTrigger({ uploadId, pending }: { uploadId: number; pending: boolean }) {
  const router = useRouter();
  const started = useRef(false);

  useEffect(() => {
    if (!pending || started.current) return;
    started.current = true;
    fetch(`/svc/api/enrich/${uploadId}`, { method: "POST" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (res.ok && (data.explained ?? 0) + (data.suggested ?? 0) > 0) router.refresh();
      })
      .catch((err: unknown) => console.warn("AI explanations unavailable", err));
  }, [pending, uploadId, router]);

  return null;
}
