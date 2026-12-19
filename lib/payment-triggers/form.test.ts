import { describe, expect, it } from "vitest";
import {
  emptyPaymentTriggerDraft,
  getPaymentTriggerChanges,
  getPaymentTriggerDraft,
  readPaymentTriggerDraft,
} from "./form";
import type { PaymentTrigger } from "./types";

const rule: PaymentTrigger = {
  rule_id: "1f0d2c4e-1234-6000-8000-000000000001",
  account_id: "acc_123",
  pot_id: "pot_456",
  amount_type: "fixed",
  amount: 550,
  percentage: null,
  match_text: "Acme",
  min_payment_amount: 10000,
  status: "active",
  created_at: "2026-12-01T09:00:00Z",
  updated_at: "2026-12-01T09:00:00Z",
};

describe("payment trigger form", () => {
  it("converts pounds to pence and omits blank optional filters", () => {
    expect(readPaymentTriggerDraft({ ...emptyPaymentTriggerDraft, amount: "5.5" })).toEqual({
      amount: { amount_type: "fixed", amount: 550, percentage: null },
      matchText: null,
      minimum: null,
    });
    expect(readPaymentTriggerDraft({
      ...emptyPaymentTriggerDraft,
      amountType: "percentage",
      percentage: "10",
      matchText: "  Acme ",
      hasMinimum: true,
      minimum: "100",
    })).toEqual({
      amount: { amount_type: "percentage", amount: null, percentage: 10 },
      matchText: "Acme",
      minimum: 10000,
    });
  });

  it("explains invalid amounts, percentages and minimums", () => {
    expect(readPaymentTriggerDraft({ ...emptyPaymentTriggerDraft, amount: "0" })).toEqual({
      error: expect.stringMatching(/fixed amount/),
    });
    expect(readPaymentTriggerDraft({ ...emptyPaymentTriggerDraft, amountType: "percentage", percentage: "101" })).toEqual({
      error: expect.stringMatching(/1 to 100/),
    });
    expect(readPaymentTriggerDraft({ ...emptyPaymentTriggerDraft, amount: "1", hasMinimum: true })).toEqual({
      error: expect.stringMatching(/minimum/),
    });
  });

  it("keeps hidden saved amounts when their fields are left blank", () => {
    const draft = getPaymentTriggerDraft(rule, true);
    expect(draft).toMatchObject({ amount: "", minimum: "", hasMinimum: true, matchText: "Acme" });
    const values = readPaymentTriggerDraft(draft, { amount: rule.amount, minimum: rule.min_payment_amount });
    expect("error" in values ? values : getPaymentTriggerChanges(rule, values)).toEqual({});
  });

  it("sends the new type with its value and null for cleared filters", () => {
    const values = readPaymentTriggerDraft({
      ...getPaymentTriggerDraft(rule, false),
      amountType: "percentage",
      percentage: "20",
      matchText: " ",
      hasMinimum: false,
    });
    expect("error" in values ? values : getPaymentTriggerChanges(rule, values)).toEqual({
      amount_type: "percentage",
      percentage: 20,
      match_text: null,
      min_payment_amount: null,
    });
  });
});
