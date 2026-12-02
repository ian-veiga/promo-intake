import { dateBR, money } from "@/lib/format";
import type { Product, ReceivedRow, RowReason } from "@/lib/types";

// Display-only pieces of a row card. No rule runs here and nothing is decided here.

// --- Price context for the reviewer --------------------------------------------------

/**
 * Promo price next to the catalog's current price and cost, so a reviewer can decide
 * without opening the catalog. The discount uses the same rounding as reasons.discount_pct
 * (whole number, half up). It is per-row display, not a dashboard number.
 */
export function PriceLine({ row, product }: { row: ReceivedRow; product?: Product }) {
  if (!product || row.promo_price === null) return null;
  const promo = Number(row.promo_price);
  const current = Number(product.current_price);
  const cost = Number(product.cost);
  const discount = Math.round(((current - promo) / current) * 100);
  const belowCost = promo < cost;
  const deep = discount > 50;
  const notReduced = promo >= current;

  return (
    <dl className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line text-xs sm:grid-cols-4">
      <Cell label="Preço promocional" value={money(promo)} strong />
      <Cell label="Preço atual" value={money(current)} tone={notReduced ? "warn" : undefined} />
      <Cell label="Custo" value={money(cost)} tone={belowCost ? "bad" : undefined} note={belowCost ? "promoção abaixo do custo" : undefined} />
      <Cell
        label="Desconto"
        value={notReduced ? "nenhum" : `${discount}%`}
        tone={deep ? "bad" : notReduced ? "warn" : undefined}
        note={deep ? "acima de 50%" : undefined}
      />
    </dl>
  );
}

function Cell({ label, value, strong, tone, note }: { label: string; value: string; strong?: boolean; tone?: "bad" | "warn"; note?: string }) {
  const color = tone === "bad" ? "text-red-700" : tone === "warn" ? "text-amber-800" : "text-ink";
  return (
    <div className="bg-surface px-3 py-2">
      <dt className="text-stone-500">{label}</dt>
      <dd className={`text-sm tabular-nums ${strong ? "font-semibold" : ""} ${color}`}>
        {value}
        {note && <span className="ml-1 text-xs font-normal">· {note}</span>}
      </dd>
    </div>
  );
}

// --- Origin of AI output ---------------------------------------------------------------

const FACT_LABELS: Record<string, string> = {
  price: "Preço promocional",
  cost: "Custo",
  current_price: "Preço atual",
  discount_pct: "Desconto (%)",
  start: "Início",
  end: "Fim",
  received_on: "Recebida em",
  days: "Duração (dias)",
  code: "Código",
  branch: "Filial",
  sent: "Descrição enviada",
  catalog: "Descrição no cadastro",
  suggested_code: "Código sugerido",
  other_row: "Outra linha",
  upload_id: "Lote",
  raw: "Texto na planilha",
  value: "Valor lido",
  field: "Campo",
};
const MONEY_FACTS = new Set(["price", "cost", "current_price"]);
const FIELD_LABELS: Record<string, string> = {
  preco_promocional: "preço promocional",
  data_inicio: "data de início",
  data_fim: "data de fim",
};

function factValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (MONEY_FACTS.has(key)) return money(value as string);
  if (key === "field") return FIELD_LABELS[String(value)] ?? String(value);
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return dateBR(value);
  return String(value);
}

function Facts({ reason }: { reason: RowReason }) {
  const entries = Object.entries(reason.facts ?? {});
  if (entries.length === 0) return null;
  return (
    <ul className="mt-1 grid gap-x-4 sm:grid-cols-2">
      {entries.map(([k, v]) => (
        <li key={k}>
          <span className="text-stone-500">{FACT_LABELS[k] ?? k}:</span> <span className="text-ink">{factValue(k, v)}</span>
        </li>
      ))}
    </ul>
  );
}

function OriginBox({ children }: { children: React.ReactNode }) {
  return (
    <details className="group mt-2 text-xs text-stone-600">
      <summary className="inline-flex items-center gap-1 font-medium hover:text-ink">
        <span aria-hidden className="font-mono transition-transform group-open:rotate-90">›</span>
        ver origem
      </summary>
      <div className="mt-2 space-y-2 rounded-md border border-line bg-surface p-3">{children}</div>
    </details>
  );
}

/** What the AI received for this row (same fields as backend/main.py `enrich`) and how its answer was checked. */
export function ExplanationOrigin({ row }: { row: ReceivedRow }) {
  const sent: [string, string][] = [
    ["Linha", row.source_row_id ?? String(row.line_number)],
    ["Produto", row.product_code ?? "—"],
    ["Descrição enviada", row.description ?? "—"],
    ["Filial", row.branch_code ?? "—"],
    ["Preço promocional", money(row.promo_price)],
    ["Período", `${dateBR(row.start_date)} → ${dateBR(row.end_date)}`],
    ["Solicitante", row.requester ?? "—"],
  ];
  return (
    <OriginBox>
      <p>
        Texto escrito por IA (OpenAI) depois da classificação. A IA <strong>não decide</strong> a situação da linha: ela só
        explica os motivos que as regras já encontraram.
      </p>
      <div>
        <p className="font-medium text-stone-700">Dados da linha enviados à IA</p>
        <ul className="mt-1 grid gap-x-4 sm:grid-cols-2">
          {sent.map(([k, v]) => (
            <li key={k}>
              <span className="text-stone-500">{k}:</span> <span className="text-ink">{v}</span>
            </li>
          ))}
        </ul>
      </div>
      {row.row_reasons.map((r, i) => (
        <div key={i}>
          <p className="font-medium text-stone-700">Motivo enviado: {r.message}</p>
          <Facts reason={r} />
        </div>
      ))}
      <p className="border-t border-line pt-2">
        <strong>Conferência automática:</strong> todo número citado no texto precisa existir nos dados acima; se não existir,
        o texto é descartado e fica só a mensagem fixa. Uma sugestão de produto só aparece se o código existir no cadastro, e
        nunca é aplicada sozinha.
      </p>
    </OriginBox>
  );
}

/** For the "Valor lido pela IA" reason: the raw text no rule could read, and what the AI read. */
export function AiReadOrigin({ reason }: { reason: RowReason }) {
  return (
    <OriginBox>
      <p>
        Nenhuma regra conseguiu ler este valor, então ele foi enviado à IA. O código confere o resultado (preço maior que
        zero, data que existe no calendário) e a linha <strong>sempre vai para revisão</strong>: uma pessoa confirma antes
        de cadastrar.
      </p>
      <Facts reason={reason} />
    </OriginBox>
  );
}
