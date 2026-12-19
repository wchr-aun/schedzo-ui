import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useSWRConfig, type ScopedMutator } from "swr";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DataProvider } from "@/components/providers/data-provider";
import { MoneyVisibilityProvider } from "@/components/providers/money-visibility-provider";
import { ToastProvider } from "@/components/providers/toast-provider/toast-provider";
import { CreatePaymentTrigger } from "./create-payment-trigger";

const accounts = [
  { id: "acc_main", description: "user_1", balance_details: null },
  { id: "acc_joint", description: "Joint account", balance_details: null },
];
const pot = (id: string, name: string, deleted = false) => ({
  id, name, deleted, balance: 0, currency: "GBP", cover_image_url: null, type: "default",
});
const potsByAccount: Record<string, unknown[]> = {
  acc_main: [pot("pot_closed", "Old pot", true), pot("pot_savings", "Savings")],
  acc_joint: [pot("pot_bills", "Bills")],
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const fetchMock = vi.fn<typeof fetch>();
let createResponse: () => Response;

let mutate: ScopedMutator;

// Exposes the isolated SWR cache so a test can simulate a background refresh.
function CacheProbe() {
  mutate = useSWRConfig().mutate;
  return null;
}

function tree(showForm = true) {
  return (
    <ToastProvider>
      <MoneyVisibilityProvider>
        <DataProvider>
          {showForm ? <CreatePaymentTrigger userId="user_1" /> : <p>Another console page</p>}
          <CacheProbe />
        </DataProvider>
      </MoneyVisibilityProvider>
    </ToastProvider>
  );
}

function renderForm() {
  const result = render(tree());
  fireEvent.click(screen.getByRole("button", { name: /add a deposit rule/i }));
  return result;
}

function choose(label: string, option: string) {
  fireEvent.click(screen.getByLabelText(label));
  fireEvent.click(screen.getByRole("option", { name: option }));
}

function createBody() {
  const call = fetchMock.mock.calls.find(([url, init]) => url === "/api/payment-triggers" && init?.method === "POST");
  return call ? JSON.parse(String(call[1]?.body)) : undefined;
}

beforeEach(() => {
  fetchMock.mockReset();
  createResponse = () => json({}, 201);
  fetchMock.mockImplementation(async (input, init) => {
    const url = String(input);
    if (url === "/api/accounts") return json({ accounts });
    const potsMatch = /^\/api\/accounts\/([^/]+)\/pots$/.exec(url);
    if (potsMatch) return json({ pots: potsByAccount[potsMatch[1]] });
    if (url === "/api/payment-triggers" && init?.method === "POST") return createResponse();
    return json({ rules: [], total: 0, limit: 50, offset: 0 });
  });
  vi.stubGlobal("fetch", fetchMock);
});

describe("CreatePaymentTrigger", () => {
  it("offers only open pots and creates a fixed rule in pence", async () => {
    renderForm();

    expect(await screen.findByLabelText("Deposit into pot")).toHaveTextContent("Savings");
    fireEvent.click(screen.getByLabelText("Deposit into pot"));
    expect(screen.queryByRole("option", { name: "Old pot" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: "Savings" }));

    fireEvent.change(screen.getByLabelText("Fixed amount (£)"), { target: { value: "12.50" } });
    fireEvent.change(screen.getByLabelText("Match text (optional)"), { target: { value: "  Acme Payroll " } });
    fireEvent.click(screen.getByRole("switch", { name: "Set a minimum incoming payment" }));
    fireEvent.change(screen.getByLabelText("Minimum incoming payment (£)"), { target: { value: "1000" } });
    fireEvent.click(screen.getByRole("button", { name: "Create deposit rule" }));

    await waitFor(() => expect(createBody()).toEqual({
      account_id: "acc_main",
      pot_id: "pot_savings",
      amount_type: "fixed",
      amount: 1250,
      match_text: "Acme Payroll",
      min_payment_amount: 100000,
    }));
    expect(await screen.findByText("Deposit rule created.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create deposit rule" })).not.toBeInTheDocument();
  });

  it("creates a percentage rule for another account's pot", async () => {
    renderForm();
    await screen.findByLabelText("Deposit into pot");

    choose("When money arrives in", "Joint Account");
    await waitFor(() => expect(screen.getByLabelText("Deposit into pot")).toHaveTextContent("Bills"));
    choose("Deposit", "Percentage of payment (%)");
    fireEvent.change(screen.getByLabelText("Percentage (1–100%)"), { target: { value: "15" } });
    fireEvent.click(screen.getByRole("button", { name: "Create deposit rule" }));

    await waitFor(() => expect(createBody()).toEqual({
      account_id: "acc_joint",
      pot_id: "pot_bills",
      amount_type: "percentage",
      percentage: 15,
    }));
  });

  it("keeps mistyped amounts visible and explains them", async () => {
    renderForm();
    await screen.findByLabelText("Deposit into pot");

    fireEvent.change(screen.getByLabelText("Fixed amount (£)"), { target: { value: "5,00" } });
    expect(screen.getByLabelText("Fixed amount (£)")).toHaveValue("5,00");
    fireEvent.click(screen.getByRole("button", { name: "Create deposit rule" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Enter a fixed amount in pounds, such as 5 or 5.50.");
    expect(createBody()).toBeUndefined();
  });

  it("validates amounts before calling the backend", async () => {
    renderForm();
    await screen.findByLabelText("Deposit into pot");

    choose("Deposit", "Percentage of payment (%)");
    fireEvent.change(screen.getByLabelText("Percentage (1–100%)"), { target: { value: "101" } });
    fireEvent.click(screen.getByRole("button", { name: "Create deposit rule" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Enter a whole percentage from 1 to 100.");
    expect(createBody()).toBeUndefined();
  });

  it("explains Monzo approval in the form instead of a toast", async () => {
    createResponse = () => json({ code: "monzo_approval_required", source: "backend" }, 403);
    renderForm();
    await screen.findByLabelText("Deposit into pot");

    fireEvent.change(screen.getByLabelText("Fixed amount (£)"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Create deposit rule" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/Approve access in the Monzo app/);
    expect(screen.queryByText("Creating deposit rule…")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create deposit rule" })).toBeEnabled();
  });

  it("explains when the rule quota is reached", async () => {
    createResponse = () => json({ error: "payment_trigger_quota_reached", source: "backend" }, 429);
    renderForm();
    await screen.findByLabelText("Deposit into pot");

    fireEvent.change(screen.getByLabelText("Fixed amount (£)"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Create deposit rule" }));

    expect(await screen.findByText(/reached the deposit rule limit/)).toBeInTheDocument();
  });

  it("explains when an account has no open pots", async () => {
    potsByAccount.acc_joint = [pot("pot_gone", "Gone", true)];
    renderForm();
    await screen.findByLabelText("Deposit into pot");

    choose("When money arrives in", "Joint Account");

    expect(await screen.findByText("This account has no open pots.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create deposit rule" })).toBeDisabled();
    potsByAccount.acc_joint = [pot("pot_bills", "Bills")];
  });
});

describe("CreatePaymentTrigger safeguards", () => {
  function createCalls() {
    return fetchMock.mock.calls.filter(([url, init]) => url === "/api/payment-triggers" && init?.method === "POST");
  }

  it("keeps a duplicate warning after an uncertain failure and confirms before retrying", async () => {
    createResponse = () => json({ error: "create_payment_trigger_unavailable", source: "backend" }, 502);
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    renderForm();
    await screen.findByLabelText("Deposit into pot");

    fireEvent.change(screen.getByLabelText("Fixed amount (£)"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Create deposit rule" }));
    expect(await screen.findByText(/The rule may have been created/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Create deposit rule" })).toBeEnabled());

    // Editing the form or closing it does not clear the warning.
    fireEvent.change(screen.getByLabelText("Fixed amount (£)"), { target: { value: "6" } });
    fireEvent.click(screen.getByRole("button", { name: /not now/i }));
    expect(screen.getByText(/The rule may have been created/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /add a deposit rule/i }));
    await screen.findByLabelText("Deposit into pot");
    fireEvent.change(screen.getByLabelText("Fixed amount (£)"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Create deposit rule" }));

    expect(confirm).toHaveBeenCalled();
    expect(createCalls()).toHaveLength(1);
    vi.unstubAllGlobals();
  });

  it("keeps the duplicate warning after leaving and returning to the page", async () => {
    let resolveCreate: (response: Response) => void = () => undefined;
    createResponse = () => new Promise<Response>((resolve) => {
      resolveCreate = resolve;
    }) as unknown as Response;
    const { rerender } = renderForm();
    await screen.findByLabelText("Deposit into pot");
    fireEvent.change(screen.getByLabelText("Fixed amount (£)"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Create deposit rule" }));
    await waitFor(() => expect(createCalls()).toHaveLength(1));

    // Navigate away while the create is unresolved, then come back.
    rerender(tree(false));
    rerender(tree(true));

    expect(await screen.findByText(/The rule may have been created/)).toBeInTheDocument();
    await act(async () => resolveCreate(json({}, 201)));
    await waitFor(() => expect(screen.queryByText(/The rule may have been created/)).not.toBeInTheDocument());
  });

  it("asks for a new pot when the chosen pot closes during a refresh", async () => {
    renderForm();
    expect(await screen.findByLabelText("Deposit into pot")).toHaveTextContent("Savings");

    potsByAccount.acc_main = [pot("pot_savings", "Savings", true), pot("pot_holiday", "Holiday")];
    await act(async () => {
      await mutate("/api/accounts/acc_main/pots");
    });

    expect(await screen.findByText("The pot you chose is no longer open. Choose another pot.")).toBeInTheDocument();
    expect(screen.getByLabelText("Deposit into pot")).toHaveTextContent("Choose a pot");
    expect(screen.getByRole("button", { name: "Create deposit rule" })).toBeDisabled();
    fireEvent.keyDown(screen.getByLabelText("Deposit into pot"), { key: "ArrowDown" });
    expect(screen.getByRole("option", { name: "Holiday" })).toHaveFocus();
    potsByAccount.acc_main = [pot("pot_closed", "Old pot", true), pot("pot_savings", "Savings")];
  });
});
