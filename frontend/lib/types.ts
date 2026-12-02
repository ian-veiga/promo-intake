export type Status = "registered" | "review" | "rejected";

export type Product = { code: string; description: string; current_price: number; cost: number };

export type RowReason = {
  code: string;
  severity: "reject" | "review";
  priority: number;
  message: string;
  facts: Record<string, unknown>;
  ai_explanation: string | null;
};

export type ReceivedRow = {
  id: number;
  upload_id: number;
  line_number: number;
  source_row_id: string | null;
  raw: Record<string, string>;
  product_code: string | null;
  description: string | null;
  branch_code: string | null;
  promo_price: number | null;
  start_date: string | null;
  end_date: string | null;
  requester: string | null;
  suggested_product_code: string | null;
  status: Status;
  primary_reason: string | null;
  normalization_notes: string[];
  decided_by: "rules" | "human";
  decision_note: string | null;
  decided_at: string | null;
  row_reasons: RowReason[];
};

export type UploadSummary = {
  upload_id: number;
  file_name: string;
  received_on: string;
  uploaded_at: string;
  mapping_source: "rules" | "ai_confirmed";
  total_rows: number;
  received: number;
  registered: number;
  review: number;
  rejected: number;
};

export type ProcessResponse =
  | { upload_id: number; counts: Record<string, number> }
  | {
      error: string;
      message: string;
      headers?: string[];
      mapping?: Record<string, string>;
      upload_id?: number;
    };
