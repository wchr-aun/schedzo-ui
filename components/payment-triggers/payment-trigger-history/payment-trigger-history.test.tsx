import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataProvider } from "@/components/providers/data-provider";
import { MoneyVisibilityProvider } from "@/components/providers/money-visibility-provider";
import { ToastProvider } from "@/components/providers/toast-provider/toast-provider";
import { formatMoney } from "@/lib/formatting/money";
import type { PaymentTriggerExecution } from "@/lib/payment-triggers/types";
import { PaymentTriggerHistory, type HistoryRuleFilter } from "./payment-trigger-history";

const RULE_ID = "1f0d2c4e-1234-6000-8000-000000000001";

function execution(index: number, status: PaymentTriggerExecution["status"], executedAt: string | null): PaymentTriggerExecution {
  return {
    execution_id: `1f0d2c4e-1234-6000-8000-00000000005${index}`,
    rule_id: RULE_ID,
    account_id: "acc_main",
    pot_id: "pot_savings",
    monzo_transaction_id: `tx_${index}`,
    incoming_amount: 250000,
    deposit_amount: 25000 + index,
    status,
    created_at: "2026-11-01T09:00:00Z",
    executed_at: executedAt,
  };
}

const executions = [
  execution(1, "completed", "2026-11-02T10:30:00Z"),
  execution(2, "running", null),
  execution(3, "failed", "2026-11-03T10:30:00Z"),
  execution(4, "unknown", null),
];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const fetchMock = vi.fn<typeof fetch>();

function renderHistory(ruleFilter: HistoryRuleFilter | null = null, onClearRule = vi.fn()) {
  render(
    <ToastProvider>
      <MoneyVisibilityProvider>
        <DataProvider>
          <PaymentTriggerHistory userId="user_1" ruleFilter={ruleFilter} onClearRule={onClearRule} />
        </DataProvider>
      </MoneyVisibilityProvider>
    </ToastProvider>,
  );
}

function historyUrls() {
  return fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith("/api/payment-triggers/executions"));
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (input) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname === "/api/accounts") return json({ accounts: [] });
    if (url.pathname === "/api/accounts/acc_main/pots") {
      return json({ pots: [{ id: "pot_savings", name: "Savings", deleted: false, balance: 0, currency: "GBP", cover_image_url: null, type: "default" }] });
    }
    const statuses = url.searchParams.get("status")?.split(",") ?? [];
    const matching = executions.filter((item) => statuses.includes(item.status));
    return json({ executions: matching, total: matching.length, limit: 50, offset: 0 });
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("PaymentTriggerHistory", () => {
  it("keeps checking an in-progress deposit after a transient failure", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const responses = [
      () => json({ executions: [execution(2, "running", null)], total: 1, limit: 50, offset: 0 }),
      () => json({ error: "payment_trigger_executions_failed" }, 502),
      () => json({ executions: [execution(2, "completed", "2026-11-02T10:30:00Z")], total: 1, limit: 50, offset: 0 }),
    ];
    fetchMock.mockImplementation(async (input) => String(input).startsWith("/api/payment-triggers/executions")
      ? (responses.shift() ?? responses[0] ?? (() => json({ error: "unexpected" }, 500)))()
      : json({ accounts: [] }));
    renderHistory();
    expect(await screen.findByText("In progress")).toBeInTheDocument();

    for (let tick = 0; tick < 3 && !screen.queryByText("Completed"); tick += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(15_000);
      });
    }

    expect(await screen.findByText("Completed")).toBeInTheDocument();
    expect(historyUrls()).toHaveLength(3);
  });

  it("shows every status with amounts, pot and the best timestamp", async () => {
    renderHistory();

    const items = await screen.findAllByRole("listitem");
    expect(items).toHaveLength(4);
    expect(items[0]).toHaveTextContent(`+${formatMoney(25001, "GBP")} to Savings`);
    expect(items[0]).toHaveTextContent(`From an incoming payment of ${formatMoney(250000, "GBP")}`);
    expect(screen.getByText("Completed")).toHaveAttribute("data-tone", "completed");
    expect(screen.getByText("In progress")).toHaveAttribute("data-tone", "pending");
    expect(screen.getByText("Failed")).toHaveAttribute("data-tone", "failed");
    expect(screen.getByText("Unknown")).toHaveAttribute("data-tone", "cancelled");
    expect(items[3]).toHaveTextContent("The outcome could not be confirmed.");
    // Executed time when present, otherwise the time the payment was received.
    expect(items[0].querySelector("time")).toHaveAttribute("datetime", "2026-11-02T10:30:00Z");
    expect(items[1].querySelector("time")).toHaveAttribute("datetime", "2026-11-01T09:00:00Z");
    expect(historyUrls()).toEqual(["/api/payment-triggers/executions?status=completed%2Crunning%2Cfailed%2Cunknown"]);
  });

  it("filters by status", async () => {
    renderHistory();
    await screen.findAllByRole("listitem");

    fireEvent.click(screen.getByRole("button", { name: /status.*4 selected/i }));
    for (const label of ["Completed", "In progress", "Failed"]) {
      fireEvent.click(screen.getByRole("checkbox", { name: label }));
    }

    await waitFor(() => expect(historyUrls()).toContain("/api/payment-triggers/executions?status=unknown"));
    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(1));
  });

  it("filters by a rule and can show all rules again", async () => {
    const onClearRule = vi.fn();
    renderHistory({ ruleId: RULE_ID, label: "Savings rule" }, onClearRule);

    expect(await screen.findByText("Showing deposits for the Savings rule.")).toBeInTheDocument();
    expect(historyUrls()[0]).toContain(`rule_id=${RULE_ID}`);
    fireEvent.click(screen.getByRole("button", { name: "Show all rules" }));
    expect(onClearRule).toHaveBeenCalled();
  });

  it("shows an empty state", async () => {
    fetchMock.mockImplementation(async (input) => String(input).startsWith("/api/payment-triggers/executions")
      ? json({ executions: [], total: 0, limit: 50, offset: 0 })
      : json({ accounts: [] }));
    renderHistory();
    expect(await screen.findByText("No deposits match these filters yet.")).toBeInTheDocument();
  });

  it("shows a load error", async () => {
    fetchMock.mockImplementation(async () => json({ error: "payment_trigger_executions_failed" }, 502));
    renderHistory();
    expect(await screen.findByText("Could not load deposit history.")).toBeInTheDocument();
  });
});
