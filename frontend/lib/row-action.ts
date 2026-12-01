import "server-only";

import { NextResponse } from "next/server";

import { DbError, rpc } from "./db";

// Shared handler for POST /api/rows/{id}/approve|reject -> approve_row / reject_row RPC.
export async function rowAction(request: Request, id: string, action: "approve" | "reject") {
  if (!/^\d+$/.test(id)) {
    return NextResponse.json({ error: "invalid", message: "Linha inválida." }, { status: 400 });
  }
  let note: string | null = null;
  try {
    const body = (await request.json()) as { note?: unknown };
    note = typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 500) : null;
  } catch {
    // empty body is fine for approve
  }
  if (action === "reject" && !note) {
    return NextResponse.json({ error: "invalid", message: "Informe o motivo da rejeição." }, { status: 400 });
  }
  try {
    const result = await rpc(action === "approve" ? "approve_row" : "reject_row", {
      p_row_id: Number(id),
      p_note: note,
    });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof DbError) {
      return NextResponse.json({ error: err.kind, message: err.message }, { status: err.status });
    }
    console.error(err);
    return NextResponse.json({ error: "unexpected", message: "Erro inesperado." }, { status: 500 });
  }
}
