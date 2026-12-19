import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataProvider } from "@/components/providers/data-provider";
import { MoneyVisibilityProvider } from "@/components/providers/money-visibility-provider";
import { ToastProvider } from "@/components/providers/toast-provider/toast-provider";
import { formatMoney } from "@/lib/formatting/money";
import type { PaymentTrigger } from "@/lib/payment-triggers/types";
import { PaymentTriggerRules } from "./payment-trigger-rules";

const RULE_ID = "1f0d2c4e-1234-6000-8000-000000000001";

const fixedRule: PaymentTrigger = {
  rule_id: RULE_ID,
  account_id: "acc_main",
  pot_id: "pot_savings",
  amount_type: "fixed",
  amount: 550,
  percentage: null,
  match_text: "Acme",
  min_payment_amount: 100000,
  status: "active",
  created_at: "2026-12-01T09:00:00Z",
  updated_at: "2026-12-01T09:00:00Z",
};

const deletedRule: PaymentTrigger = {
  ...fixedRule,
  rule_id: "1f0d2c4e-1234-6000-8000-000000000002",
  pot_id: "pot_bills",
  amount_type: "percentage",
  amount: null,
  percentage: 10,
  match_text: null,
  min_payment_amount: null,
  status: "deactivated",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const fetchMock = vi.fn<typeof fetch>();
let rules: PaymentTrigger[];
let mutationResponse: () => Response;
const onShowHistory = vi.fn();

function renderRules() {
  render(
    <ToastProvider>
      <MoneyVisibilityProvider>
        <DataProvider>
          <PaymentTriggerRules userId="user_1" onShowHistory={onShowHistory} />
        </DataProvider>
      </MoneyVisibilityProvider>
    </ToastProvider>,
  );
}

function mutation(method: string) {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === method);
  return call ? { url: call[0], body: call[1]?.body ? JSON.parse(String(call[1].body)) : undefined } : undefined;
}

beforeEach(() => {
  rules = [fixedRule];
  mutationResponse = () => json(fixedRule);
  onShowHistory.mockReset();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (input, init) => {
    const url = new URL(String(input), "http://localhost");
    if (init?.method === "PATCH" || init?.method === "DELETE") return mutationResponse();
    if (url.pathname === "/api/accounts") {
      return json({ accounts: [{ id: "acc_main", description: "user_1", balance_details: null }] });
    }
    if (url.pathname === "/api/accounts/acc_main/pots") {
      return json({
        pots: [
          { id: "pot_savings", name: "Savings", deleted: false, balance: 0, currency: "GBP", cover_image_url: null, type: "default" },
          { id: "pot_bills", name: "Bills", deleted: true, balance: 0, currency: "GBP", cover_image_url: null, type: "default" },
        ],
      });
    }
    const statuses = url.searchParams.get("status")?.split(",") ?? [];
    const matching = rules.filter((rule) => statuses.includes(rule.status));
    return json({ rules: matching, total: matching.length, limit: 50, offset: 0 });
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("confirm", vi.fn(() => true));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("PaymentTriggerRules", () => {
  it("summarises active rules with their pot, amount and filters", async () => {
    renderRules();

    const card = (await screen.findByText("Savings")).closest("li")!;
    expect(card).toHaveTextContent(formatMoney(550, "GBP"));
    expect(card).toHaveTextContent("Fixed deposit per payment");
    expect(card).toHaveTextContent("when money arrives in Main Account");
    expect(card).toHaveTextContent("“Acme”");
    expect(card).toHaveTextContent(formatMoney(100000, "GBP"));
    expect(within(card).getByText("Active")).toHaveAttribute("data-tone", "completed");
    expect(fetchMock).toHaveBeenCalledWith("/api/payment-triggers?status=active", { cache: "no-store" });
  });

  it("shows deleted rules without edit or delete actions", async () => {
    rules = [fixedRule, deletedRule];
    renderRules();
    await screen.findByText("Savings");

    fireEvent.click(screen.getByRole("switch", { name: "Show deleted rules" }));

    const card = (await screen.findByText("Bills")).closest("li")!;
    expect(card).toHaveTextContent("10%");
    expect(card).toHaveTextContent("(closed)");
    expect(card).toHaveTextContent("Any incoming payment");
    expect(card).toHaveTextContent("No minimum");
    expect(within(card).getByText("Deleted")).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: /edit/i })).not.toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: "Show deposit history for Bills rule" }));
    expect(onShowHistory).toHaveBeenCalledWith(deletedRule, "Bills rule");
  });

  it("switches to a percentage and clears filters without sending null amounts", async () => {
    renderRules();
    fireEvent.click(await screen.findByRole("button", { name: "Edit Savings rule" }));

    expect(screen.getByLabelText("Fixed amount (£)")).toHaveValue("5.50");
    fireEvent.click(screen.getByLabelText("Deposit"));
    fireEvent.click(screen.getByRole("option", { name: "Percentage of payment (%)" }));
    fireEvent.change(screen.getByLabelText("Percentage (1–100%)"), { target: { value: "20" } });
    fireEvent.change(screen.getByLabelText("Match text (optional)"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("switch", { name: "Set a minimum incoming payment" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(mutation("PATCH")).toEqual({
      url: `/api/payment-triggers/${RULE_ID}`,
      body: { amount_type: "percentage", percentage: 20, match_text: null, min_payment_amount: null },
    }));
    expect(await screen.findByText("Deposit rule updated.")).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Edit deposit rule" })).not.toBeInTheDocument();
  });

  it("asks for a change before saving an unchanged rule", async () => {
    renderRules();
    fireEvent.click(await screen.findByRole("button", { name: "Edit Savings rule" }));

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Change the deposit, match text or minimum before saving.");
    expect(mutation("PATCH")).toBeUndefined();
  });

  it("explains a rule deleted elsewhere and refreshes the list", async () => {
    mutationResponse = () => json({ error: "payment_trigger_deactivated", source: "backend" }, 409);
    renderRules();
    fireEvent.click(await screen.findByRole("button", { name: "Edit Savings rule" }));
    fireEvent.change(screen.getByLabelText("Fixed amount (£)"), { target: { value: "6" } });
    rules = [];

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("This deposit rule has been deleted, so it can no longer be edited.")).toBeInTheDocument();
    expect(mutation("PATCH")?.body).toEqual({ amount_type: "fixed", amount: 600 });
    expect(await screen.findByText(/No active deposit rules/)).toBeInTheDocument();
  });

  it("deletes a rule after confirmation", async () => {
    mutationResponse = () => new Response(null, { status: 204 });
    renderRules();
    fireEvent.click(await screen.findByRole("button", { name: "Delete Savings rule" }));
    rules = [{ ...fixedRule, status: "deactivated" }];

    await waitFor(() => expect(mutation("DELETE")?.url).toBe(`/api/payment-triggers/${RULE_ID}`));
    expect(window.confirm).toHaveBeenCalled();
    expect(await screen.findByText("Deposit rule deleted.")).toBeInTheDocument();
    expect(await screen.findByText(/No active deposit rules/)).toBeInTheDocument();
  });

  it("does not delete when the confirmation is cancelled", async () => {
    vi.stubGlobal("confirm", vi.fn(() => false));
    renderRules();

    fireEvent.click(await screen.findByRole("button", { name: "Delete Savings rule" }));

    expect(mutation("DELETE")).toBeUndefined();
  });

  it("keeps page controls and offers a retry when another page fails", async () => {
    rules = Array.from({ length: 50 }, (_, index) => ({
      ...fixedRule,
      rule_id: `1f0d2c4e-1234-6000-8000-${String(index).padStart(12, "0")}`,
    }));
    const listResponse = fetchMock.getMockImplementation()!;
    let failSecondPage = true;
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/payment-triggers" && !init?.method) {
        if (url.searchParams.get("offset") === "50") {
          return failSecondPage
            ? json({ error: "payment_triggers_failed" }, 502)
            : json({ rules: [{ ...fixedRule, pot_id: "pot_bills" }], total: 51, limit: 50, offset: 50 });
        }
        return json({ rules, total: 51, limit: 50, offset: 0 });
      }
      return listResponse(input, init);
    });
    renderRules();
    fireEvent.click(await screen.findByRole("button", { name: "Next" }));

    expect(await screen.findByText("Could not load deposit rules.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeEnabled();
    failSecondPage = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("Bills")).toBeInTheDocument();
    expect(screen.queryByText("Could not load deposit rules.")).not.toBeInTheDocument();
  });

  it("shows a load error", async () => {
    fetchMock.mockImplementation(async () => json({ error: "payment_triggers_failed" }, 502));
    renderRules();

    expect(await screen.findByText("Could not load deposit rules.")).toBeInTheDocument();
  });
});
