export type Currency = "PEN" | "USD";

export interface Expense {
  id: string;
  owner_id: string | null;
  date: string;
  amount: number;
  currency?: Currency;
  merchant: string;
  category: string;
  payment: string;
  note: string;
  photo: string;
  created: string;
  updated_at: string;
  dirty?: boolean;
  deleted?: boolean;
  credit_id?: string | null;
}

export type FinanceKind =
  | "income"
  | "debt"
  | "receivable"
  | "payment"
  | "disbursement"
  | "charge"
  | "settings";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type FinanceData = Record<string, any>;

export interface FinanceRecord {
  id: string;
  kind: FinanceKind;
  data: FinanceData;
  owner_id: string | null;
  updated_at: string;
  deleted?: boolean;
  dirty?: boolean;
}

export interface Plan {
  id: string;
  name: string;
  days: number;
  price_pen: number | string | null;
  published: boolean;
  tier?: "basic" | "plus";
  max_expenses?: number;
  max_finance?: number;
}

export interface AccessSnapshot {
  is_admin: boolean;
  admin_verified: boolean;
  enforcement: boolean;
  can_write: boolean;
  status: "pending" | "active" | "expired" | "suspended" | "rejected" | "not_requested";
  plan_id: string | null;
  requested_plan: string | null;
  starts_at: string | null;
  ends_at: string | null;
  server_now: string;
  requested_method?: string | null;
  requested_reference?: string;
  requested_price_pen?: number | null;
  trial_ends_at?: string | null;
  trial_active?: boolean;
  trial_days?: number;
  plans: Plan[];
  payments: { id: string; amount_pen: number; method: string; reference: string; paid_at: string }[];
}

export interface CheckoutMethod {
  method: "yape" | "plin" | "transfer";
  enabled: boolean;
  payee: string;
  phone: string;
  bank: string;
  account: string;
  cci: string;
  instructions: string;
  qr: string;
  revision: number;
}

export interface CloudUser {
  id: string;
  email?: string;
}

export interface AiStatus {
  tier: "plus" | "trial" | "none";
  enabled: boolean;
  consent: boolean;
  month: string;
  plans_used: number;
  messages_used: number;
  plans_limit: number;
  messages_limit: number;
}
export interface AiPlan {
  id: string;
  period: string;
  currency: Currency;
  content: string;
  score: number | null;
  flagged: boolean;
  created_at: string;
}
