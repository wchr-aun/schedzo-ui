export const PAYMENT_TRIGGERS_KEY = "/api/payment-triggers";
export const PAYMENT_TRIGGER_EXECUTIONS_KEY = `${PAYMENT_TRIGGERS_KEY}/executions`;
export const PAYMENT_TRIGGERS_PAGE_SIZE = 50;
// Client-only cache entry: set while a create's outcome is unknown, kept across console navigation.
export const UNCONFIRMED_CREATE_KEY = `${PAYMENT_TRIGGERS_KEY}::unconfirmed-create`;

export function getPaymentTriggerKey(ruleId: string) {
  return `${PAYMENT_TRIGGERS_KEY}/${encodeURIComponent(ruleId)}`;
}

function withPage(searchParams: URLSearchParams, offset: number) {
  if (offset > 0) {
    searchParams.set("limit", String(PAYMENT_TRIGGERS_PAGE_SIZE));
    searchParams.set("offset", String(offset));
  }
  return searchParams;
}

export function getPaymentTriggersPageKey(statuses: readonly string[], offset: number) {
  return `${PAYMENT_TRIGGERS_KEY}?${withPage(new URLSearchParams({ status: statuses.join(",") }), offset)}`;
}

export function getPaymentTriggerExecutionsPageKey(
  statuses: readonly string[],
  ruleId: string | null,
  offset: number,
) {
  const searchParams = new URLSearchParams({ status: statuses.join(",") });
  if (ruleId) searchParams.set("rule_id", ruleId);
  return `${PAYMENT_TRIGGER_EXECUTIONS_KEY}?${withPage(searchParams, offset)}`;
}

/** Match rule list pages, but not executions, so a rule change refreshes only the rule list. */
export function isPaymentTriggersKey(key: unknown) {
  return typeof key === "string" && (key === PAYMENT_TRIGGERS_KEY || key.startsWith(`${PAYMENT_TRIGGERS_KEY}?`));
}
