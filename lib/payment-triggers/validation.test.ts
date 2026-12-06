import { describe, expect, it } from "vitest";
import {
  getPage,
  getPaymentTrigger,
  getPaymentTriggerCreate,
  getPaymentTriggerExecution,
  getPaymentTriggerUpdate,
} from "./validation";

const RULE_ID = "1f0d2c4e-1234-6000-8000-000000000001";

const rule = {
  rule_id: RULE_ID,
  account_id: "acc_123",
  pot_id: "pot_456",
  amount_type: "fixed",
  amount: 500,
  percentage: null,
  match_text: "Acme",
  min_payment_amount: 10000,
  status: "active",
  created_at: "2026-12-01T09:00:00+00:00",
  updated_at: "2026-12-01T09:00:00+00:00",
};

describe("payment trigger responses", () => {
  it("accepts fixed and percentage rules and drops unknown fields", () => {
    expect(getPaymentTrigger({ ...rule, extra: "ignored" })).toEqual(rule);
    expect(getPaymentTrigger({ ...rule, amount_type: "percentage", amount: null, percentage: 10 })).toMatchObject({
      amount_type: "percentage",
      amount: null,
      percentage: 10,
    });
  });

  it("rejects rules whose amount does not match their type", () => {
    expect(getPaymentTrigger({ ...rule, percentage: 10 })).toBeNull();
    expect(getPaymentTrigger({ ...rule, amount_type: "percentage", percentage: 101, amount: null })).toBeNull();
    expect(getPaymentTrigger({ ...rule, amount: 0 })).toBeNull();
    expect(getPaymentTrigger({ ...rule, rule_id: "../other" })).toBeNull();
    expect(getPaymentTrigger({ ...rule, status: "paused" })).toBeNull();
  });

  it("accepts every execution status and a null executed time", () => {
    const execution = {
      execution_id: "1f0d2c4e-1234-6000-8000-000000000050",
      rule_id: RULE_ID,
      account_id: "acc_123",
      pot_id: "pot_456",
      monzo_transaction_id: "tx_1",
      incoming_amount: 10000,
      deposit_amount: 500,
      status: "unknown",
      created_at: "2026-12-01T09:00:00+00:00",
      executed_at: null,
    };
    expect(getPaymentTriggerExecution(execution)).toEqual(execution);
    expect(getPaymentTriggerExecution({ ...execution, status: "pending" })).toBeNull();
  });

  it("rejects a page when any item is invalid or the page exceeds its limit", () => {
    const page = { items: [rule], total: 1, limit: 50, offset: 0 };
    expect(getPage(page, "items", getPaymentTrigger)?.items).toHaveLength(1);
    expect(getPage({ ...page, items: [rule, { ...rule, amount: null }] }, "items", getPaymentTrigger)).toBeNull();
    expect(getPage({ ...page, limit: 0 }, "items", getPaymentTrigger)).toBeNull();
    expect(getPage({ ...page, items: [rule, rule], limit: 1 }, "items", getPaymentTrigger)).toBeNull();
  });
});

describe("payment trigger requests", () => {
  const create = { account_id: "acc_123", pot_id: "pot_456", amount_type: "fixed", amount: 500 };

  it("accepts a strict create body and trims match text", () => {
    expect(getPaymentTriggerCreate({ ...create, percentage: null, match_text: "  Acme  ", min_payment_amount: 10000 })).toEqual({
      ...create,
      match_text: "Acme",
      min_payment_amount: 10000,
    });
    expect(getPaymentTriggerCreate({ ...create, amount_type: "percentage", amount: null, percentage: 100 })).toEqual({
      account_id: "acc_123",
      pot_id: "pot_456",
      amount_type: "percentage",
      percentage: 100,
    });
  });

  it("rejects unknown keys, wrong amount fields and invalid filters", () => {
    expect(getPaymentTriggerCreate({ ...create, status: "active" })).toBeNull();
    expect(getPaymentTriggerCreate({ ...create, percentage: 10 })).toBeNull();
    expect(getPaymentTriggerCreate({ ...create, amount: 1.5 })).toBeNull();
    expect(getPaymentTriggerCreate({ ...create, amount_type: "percentage", amount: null, percentage: 0 })).toBeNull();
    expect(getPaymentTriggerCreate({ ...create, match_text: "   " })).toBeNull();
    expect(getPaymentTriggerCreate({ ...create, match_text: "a".repeat(256) })).toBeNull();
    expect(getPaymentTriggerCreate({ ...create, match_text: "🙂".repeat(255) })).not.toBeNull();
    expect(getPaymentTriggerCreate({ ...create, min_payment_amount: -1 })).toBeNull();
    expect(getPaymentTriggerCreate({ ...create, pot_id: "pot/../456" })).toBeNull();
  });

  it("accepts edits that switch type with only the new value, and null to clear filters", () => {
    expect(getPaymentTriggerUpdate({ amount_type: "percentage", percentage: 15 })).toEqual({
      amount_type: "percentage",
      percentage: 15,
    });
    expect(getPaymentTriggerUpdate({ match_text: null, min_payment_amount: null })).toEqual({
      match_text: null,
      min_payment_amount: null,
    });
    expect(getPaymentTriggerUpdate({ amount: 700 })).toEqual({ amount: 700 });
  });

  it("rejects empty edits, null amount fields and conflicting amounts", () => {
    expect(getPaymentTriggerUpdate({})).toBeNull();
    expect(getPaymentTriggerUpdate({ amount_type: null })).toBeNull();
    expect(getPaymentTriggerUpdate({ amount: null })).toBeNull();
    expect(getPaymentTriggerUpdate({ amount_type: "fixed", amount: 500, percentage: null })).toBeNull();
    expect(getPaymentTriggerUpdate({ amount_type: "fixed" })).toBeNull();
    expect(getPaymentTriggerUpdate({ amount: 500, percentage: 10 })).toBeNull();
    expect(getPaymentTriggerUpdate({ status: "deactivated" })).toBeNull();
  });
});
