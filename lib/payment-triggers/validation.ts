import {
  MAX_MATCH_TEXT_LENGTH,
  paymentTriggerExecutionStatuses,
  paymentTriggerStatuses,
  type PaymentTrigger,
  type PaymentTriggerAmount,
  type PaymentTriggerCreate,
  type PaymentTriggerExecution,
  type PaymentTriggerExecutionStatus,
  type PaymentTriggerStatus,
  type PaymentTriggerUpdate,
} from "./types";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Monzo account and pot IDs, such as `acc_00009…` or `pot_00009…`.
const RESOURCE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

const createKeys = new Set(["account_id", "pot_id", "amount_type", "amount", "percentage", "match_text", "min_payment_amount"]);
const updateKeys = new Set(["amount_type", "amount", "percentage", "match_text", "min_payment_amount"]);

type Page<Item> = { items: Item[]; total: number; limit: number; offset: number };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isPercentage(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 100;
}

function isDateTime(value: unknown): value is string {
  return typeof value === "string" && Boolean(value.trim()) && Number.isFinite(Date.parse(value));
}

function isAbsent(value: unknown) {
  return value === undefined || value === null;
}

/** Rule and execution IDs are UUIDs, so they are safe to place in a backend path. */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function isResourceId(value: unknown): value is string {
  return typeof value === "string" && RESOURCE_ID_PATTERN.test(value);
}

/** Return trimmed match text, or null when it is blank or longer than the backend allows. */
export function normaliseMatchText(value: string): string | null {
  const trimmed = value.trim();
  // Count code points, as the backend does, rather than UTF-16 units.
  return trimmed && Array.from(trimmed).length <= MAX_MATCH_TEXT_LENGTH ? trimmed : null;
}

function getAmount(value: Record<string, unknown>): PaymentTriggerAmount | null {
  if (value.amount_type === "fixed" && isPositiveInteger(value.amount) && isAbsent(value.percentage)) {
    return { amount_type: "fixed", amount: value.amount, percentage: null };
  }
  if (value.amount_type === "percentage" && isPercentage(value.percentage) && isAbsent(value.amount)) {
    return { amount_type: "percentage", amount: null, percentage: value.percentage };
  }
  return null;
}

/** Validate a backend rule and copy only its known fields. */
export function getPaymentTrigger(value: unknown): PaymentTrigger | null {
  if (!isRecord(value)) return null;
  const amount = getAmount(value);
  const matchText = value.match_text ?? null;
  const minimum = value.min_payment_amount ?? null;

  if (
    !amount ||
    !isUuid(value.rule_id) ||
    !isResourceId(value.account_id) ||
    !isResourceId(value.pot_id) ||
    (matchText !== null && (typeof matchText !== "string" || !matchText.trim())) ||
    (minimum !== null && !isPositiveInteger(minimum)) ||
    !paymentTriggerStatuses.includes(value.status as PaymentTriggerStatus) ||
    !isDateTime(value.created_at) ||
    !isDateTime(value.updated_at)
  ) {
    return null;
  }

  return {
    rule_id: value.rule_id,
    account_id: value.account_id,
    pot_id: value.pot_id,
    ...amount,
    match_text: matchText,
    min_payment_amount: minimum,
    status: value.status as PaymentTriggerStatus,
    created_at: value.created_at,
    updated_at: value.updated_at,
  };
}

/** Validate a backend execution and copy only its known fields. */
export function getPaymentTriggerExecution(value: unknown): PaymentTriggerExecution | null {
  if (!isRecord(value)) return null;
  const executedAt = value.executed_at ?? null;

  if (
    !isUuid(value.execution_id) ||
    !isUuid(value.rule_id) ||
    !isResourceId(value.account_id) ||
    !isResourceId(value.pot_id) ||
    typeof value.monzo_transaction_id !== "string" ||
    !value.monzo_transaction_id.trim() ||
    !isPositiveInteger(value.incoming_amount) ||
    typeof value.deposit_amount !== "number" ||
    !Number.isSafeInteger(value.deposit_amount) ||
    value.deposit_amount < 0 ||
    !paymentTriggerExecutionStatuses.includes(value.status as PaymentTriggerExecutionStatus) ||
    !isDateTime(value.created_at) ||
    (executedAt !== null && !isDateTime(executedAt))
  ) {
    return null;
  }

  return {
    execution_id: value.execution_id,
    rule_id: value.rule_id,
    account_id: value.account_id,
    pot_id: value.pot_id,
    monzo_transaction_id: value.monzo_transaction_id,
    incoming_amount: value.incoming_amount,
    deposit_amount: value.deposit_amount,
    status: value.status as PaymentTriggerExecutionStatus,
    created_at: value.created_at,
    executed_at: executedAt,
  };
}

/** Validate a paginated list, returning null if any item is invalid. */
export function getPage<Item>(
  value: unknown,
  itemsKey: string,
  getItem: (item: unknown) => Item | null,
): Page<Item> | null {
  if (!isRecord(value) || !Array.isArray(value[itemsKey])) return null;
  const { total, limit, offset } = value;
  if (
    typeof total !== "number" || !Number.isSafeInteger(total) || total < 0 ||
    typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 1 || limit > 100 ||
    typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0
  ) {
    return null;
  }

  const rawItems = value[itemsKey] as unknown[];
  if (rawItems.length > limit) return null;
  const items: Item[] = [];
  for (const rawItem of rawItems) {
    const item = getItem(rawItem);
    if (!item) return null;
    items.push(item);
  }

  return { items, total, limit, offset };
}

/** Validate a strict create request, returning the body to send to the backend. */
export function getPaymentTriggerCreate(value: unknown): PaymentTriggerCreate | null {
  if (!isRecord(value) || Object.keys(value).some((key) => !createKeys.has(key))) return null;
  if (!isResourceId(value.account_id) || !isResourceId(value.pot_id)) return null;

  const amount = getAmount(value);
  if (!amount) return null;

  const create: PaymentTriggerCreate = {
    account_id: value.account_id,
    pot_id: value.pot_id,
    amount_type: amount.amount_type,
    ...(amount.amount_type === "fixed" ? { amount: amount.amount } : { percentage: amount.percentage }),
  };

  if (!isAbsent(value.match_text)) {
    const matchText = typeof value.match_text === "string" ? normaliseMatchText(value.match_text) : null;
    if (!matchText) return null;
    create.match_text = matchText;
  }

  if (!isAbsent(value.min_payment_amount)) {
    if (!isPositiveInteger(value.min_payment_amount)) return null;
    create.min_payment_amount = value.min_payment_amount;
  }

  return create;
}

/**
 * Validate a strict edit request. Amount fields are never null; switching type
 * must include only the new type's value. Null clears an optional filter.
 */
export function getPaymentTriggerUpdate(value: unknown): PaymentTriggerUpdate | null {
  if (!isRecord(value)) return null;
  const keys = Object.keys(value);
  if (keys.length === 0 || keys.some((key) => !updateKeys.has(key))) return null;

  const update: PaymentTriggerUpdate = {};

  if ("amount_type" in value) {
    if (value.amount_type === "fixed" && isPositiveInteger(value.amount) && !("percentage" in value)) {
      update.amount_type = "fixed";
      update.amount = value.amount;
    } else if (value.amount_type === "percentage" && isPercentage(value.percentage) && !("amount" in value)) {
      update.amount_type = "percentage";
      update.percentage = value.percentage;
    } else {
      return null;
    }
  } else if ("amount" in value && "percentage" in value) {
    return null;
  } else if ("amount" in value) {
    if (!isPositiveInteger(value.amount)) return null;
    update.amount = value.amount;
  } else if ("percentage" in value) {
    if (!isPercentage(value.percentage)) return null;
    update.percentage = value.percentage;
  }

  if ("match_text" in value) {
    if (value.match_text === null) {
      update.match_text = null;
    } else {
      const matchText = typeof value.match_text === "string" ? normaliseMatchText(value.match_text) : null;
      if (!matchText) return null;
      update.match_text = matchText;
    }
  }

  if ("min_payment_amount" in value) {
    if (value.min_payment_amount !== null && !isPositiveInteger(value.min_payment_amount)) return null;
    update.min_payment_amount = value.min_payment_amount;
  }

  return update;
}
