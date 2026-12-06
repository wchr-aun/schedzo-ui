import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DataProvider } from "@/components/providers/data-provider";
import { MoneyVisibilityProvider } from "@/components/providers/money-visibility-provider";
import { ToastProvider } from "@/components/providers/toast-provider/toast-provider";
import type { PaymentTrigger } from "@/lib/payment-triggers/types";
import { PaymentTriggerCard } from "./payment-trigger-card";

const rule: PaymentTrigger = {
  rule_id: "1f0d2c4e-1234-6000-8000-000000000001",
  account_id: "acc_main",
  pot_id: "pot_savings",
  amount_type: "fixed",
  amount: 500,
  percentage: null,
  match_text: null,
  min_payment_amount: null,
  status: "active",
  created_at: "2026-12-01T09:00:00Z",
  updated_at: "2026-12-01T09:00:00Z",
};

function card(current: PaymentTrigger, onEdit: (update: unknown) => Promise<boolean>) {
  return (
    <ToastProvider>
      <MoneyVisibilityProvider>
        <DataProvider>
          <ul>
            <PaymentTriggerCard rule={current} onEdit={onEdit} onDelete={vi.fn()} onShowHistory={vi.fn()} />
          </ul>
        </DataProvider>
      </MoneyVisibilityProvider>
    </ToastProvider>
  );
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ accounts: [], pots: [] }), { status: 200 })));
});

describe("PaymentTriggerCard", () => {
  it("sends only the fields edited, even if the rule refreshes during the edit", async () => {
    const onEdit = vi.fn(async () => true);
    const { rerender } = render(card(rule, onEdit));
    fireEvent.click(screen.getByRole("button", { name: /^Edit .* rule$/ }));

    // Another tab changed the amount; this edit only touches the match text.
    rerender(card({ ...rule, amount: 2000, updated_at: "2026-12-02T09:00:00Z" }, onEdit));
    fireEvent.change(screen.getByLabelText("Match text (optional)"), { target: { value: "Acme" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(onEdit).toHaveBeenCalledWith({ match_text: "Acme" }));
  });
});
