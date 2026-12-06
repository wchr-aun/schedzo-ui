import { formatPenceAsPounds, parsePoundsToPence } from "@/lib/formatting/money";
import {
  MAX_MATCH_TEXT_LENGTH,
  type PaymentTrigger,
  type PaymentTriggerAmount,
  type PaymentTriggerAmountType,
  type PaymentTriggerUpdate,
} from "./types";
import { normaliseMatchText } from "./validation";

/** Editable form values. Money is entered in pounds and sent in pence. */
export type PaymentTriggerDraft = {
  amountType: PaymentTriggerAmountType;
  amount: string;
  percentage: string;
  matchText: string;
  hasMinimum: boolean;
  minimum: string;
};

export type PaymentTriggerValues = {
  amount: PaymentTriggerAmount;
  matchText: string | null;
  minimum: number | null;
};

export const emptyPaymentTriggerDraft: PaymentTriggerDraft = {
  amountType: "fixed",
  amount: "",
  percentage: "",
  matchText: "",
  hasMinimum: false,
  minimum: "",
};

/** Start an edit from a saved rule. Hidden money stays blank so it is not revealed. */
export function getPaymentTriggerDraft(rule: PaymentTrigger, hideMoney: boolean): PaymentTriggerDraft {
  return {
    amountType: rule.amount_type,
    amount: rule.amount !== null && !hideMoney ? formatPenceAsPounds(rule.amount) : "",
    percentage: rule.percentage !== null ? String(rule.percentage) : "",
    matchText: rule.match_text ?? "",
    hasMinimum: rule.min_payment_amount !== null,
    minimum: rule.min_payment_amount !== null && !hideMoney ? formatPenceAsPounds(rule.min_payment_amount) : "",
  };
}

/**
 * Validate the form. A blank money field uses its fallback, which lets an edit
 * keep a hidden saved amount without showing it.
 */
export function readPaymentTriggerDraft(
  draft: PaymentTriggerDraft,
  fallback: { amount?: number | null; minimum?: number | null } = {},
): PaymentTriggerValues | { error: string } {
  let amount: PaymentTriggerAmount;
  if (draft.amountType === "fixed") {
    const pence = draft.amount === "" ? fallback.amount ?? null : parsePoundsToPence(draft.amount);
    if (!pence) return { error: "Enter a fixed amount in pounds, such as 5 or 5.50." };
    amount = { amount_type: "fixed", amount: pence, percentage: null };
  } else {
    const percentage = /^\d{1,3}$/.test(draft.percentage.trim()) ? Number(draft.percentage.trim()) : Number.NaN;
    if (!(percentage >= 1 && percentage <= 100)) return { error: "Enter a whole percentage from 1 to 100." };
    amount = { amount_type: "percentage", amount: null, percentage };
  }

  let matchText: string | null = null;
  if (draft.matchText.trim()) {
    matchText = normaliseMatchText(draft.matchText);
    if (!matchText) return { error: `Match text must be ${MAX_MATCH_TEXT_LENGTH} characters or fewer.` };
  }

  let minimum: number | null = null;
  if (draft.hasMinimum) {
    minimum = draft.minimum === "" ? fallback.minimum ?? null : parsePoundsToPence(draft.minimum);
    if (!minimum) return { error: "Enter a minimum incoming payment in pounds, such as 100." };
  }

  return { amount, matchText, minimum };
}

/**
 * Build a PATCH body with only the changed fields. Amount changes always send
 * the type with its value and never null; cleared filters are sent as null.
 */
export function getPaymentTriggerChanges(rule: PaymentTrigger, values: PaymentTriggerValues): PaymentTriggerUpdate {
  const update: PaymentTriggerUpdate = {};
  const { amount } = values;

  if (amount.amount_type !== rule.amount_type || amount.amount !== rule.amount || amount.percentage !== rule.percentage) {
    if (amount.amount_type === "fixed") {
      update.amount_type = "fixed";
      update.amount = amount.amount;
    } else {
      update.amount_type = "percentage";
      update.percentage = amount.percentage;
    }
  }
  if (values.matchText !== rule.match_text) update.match_text = values.matchText;
  if (values.minimum !== rule.min_payment_amount) update.min_payment_amount = values.minimum;

  return update;
}
