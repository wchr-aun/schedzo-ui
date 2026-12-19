export const paymentTriggerStatuses = ["active", "deactivated"] as const;
export const defaultPaymentTriggerStatuses = ["active"] as const;
export type PaymentTriggerStatus = (typeof paymentTriggerStatuses)[number];

export const paymentTriggerExecutionStatuses = ["completed", "running", "failed", "unknown"] as const;
export type PaymentTriggerExecutionStatus = (typeof paymentTriggerExecutionStatuses)[number];

export const paymentTriggerAmountTypes = ["fixed", "percentage"] as const;
export type PaymentTriggerAmountType = (typeof paymentTriggerAmountTypes)[number];

export const MAX_MATCH_TEXT_LENGTH = 255;

// A fixed rule deposits `amount` pence; a percentage rule deposits a share of each payment.
export type PaymentTriggerAmount =
  | { amount_type: "fixed"; amount: number; percentage: null }
  | { amount_type: "percentage"; amount: null; percentage: number };

export type PaymentTrigger = PaymentTriggerAmount & {
  rule_id: string;
  account_id: string;
  pot_id: string;
  match_text: string | null;
  min_payment_amount: number | null;
  status: PaymentTriggerStatus;
  created_at: string;
  updated_at: string;
};

export type PaymentTriggerExecution = {
  execution_id: string;
  rule_id: string;
  account_id: string;
  pot_id: string;
  monzo_transaction_id: string;
  incoming_amount: number;
  deposit_amount: number;
  status: PaymentTriggerExecutionStatus;
  created_at: string;
  executed_at: string | null;
};

export type PaymentTriggersPage = {
  rules: PaymentTrigger[];
  total: number;
  limit: number;
  offset: number;
};

export type PaymentTriggerExecutionsPage = {
  executions: PaymentTriggerExecution[];
  total: number;
  limit: number;
  offset: number;
};

export type PaymentTriggerCreate = {
  account_id: string;
  pot_id: string;
  amount_type: PaymentTriggerAmountType;
  amount?: number;
  percentage?: number;
  match_text?: string;
  min_payment_amount?: number;
};

// Never null for the amount fields; null clears an optional filter.
export type PaymentTriggerUpdate = {
  amount_type?: PaymentTriggerAmountType;
  amount?: number;
  percentage?: number;
  match_text?: string | null;
  min_payment_amount?: number | null;
};
