import "server-only";

// Server-side Supabase access through PostgREST with the secret key (CLAUDE.md rule 8).
// Never import this from a client component; "server-only" makes that a build error.

export class DbError extends Error {
  constructor(
    message: string,
    public status = 502,
    public kind = "db_error",
  ) {
    super(message);
  }
}

function config(): { url: string; key: string } {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    throw new DbError("Banco de dados não configurado (SUPABASE_URL / SUPABASE_SECRET_KEY).", 500, "config");
  }
  return { url, key };
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  const { url, key } = config();
  let res: Response;
  try {
    res = await fetch(`${url}/rest/v1${path}`, {
      ...init,
      headers: { apikey: key, "Content-Type": "application/json", ...init.headers },
      cache: "no-store",
    });
  } catch (err) {
    console.error("Supabase request failed", path, err);
    throw new DbError("Não foi possível conectar ao banco de dados.");
  }
  if (!res.ok) {
    let body: { message?: string; hint?: string; code?: string } = {};
    try {
      body = await res.json();
    } catch {
      // non-JSON error body; fall through with the status text
    }
    const message = body.message ?? res.statusText;
    if (body.hint === "conflict") throw new DbError(message, 409, "conflict");
    if (body.code === "22023" || body.code === "P0002") throw new DbError(message, 400, "invalid");
    console.error("Supabase error", path, res.status, message);
    throw new DbError(`Erro no banco de dados: ${message}`, 502);
  }
  return (await res.json()) as T;
}

export function select<T>(table: string, params: Record<string, string>): Promise<T[]> {
  const qs = new URLSearchParams(params).toString();
  return request<T[]>(`/${table}?${qs}`, { method: "GET" });
}

export function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  return request<T>(`/rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });
}
