import { ToastProvider } from "@/components/providers/toast-provider/toast-provider";
import { MoneyVisibilityProvider } from "@/components/providers/money-visibility-provider";
import type { ReactElement } from "react";
import { textContent } from "@/test-utils/text";
import { act, fireEvent, render as testingRender, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DataProvider } from "@/components/providers/data-provider";
import { ScheduledTransfers } from "./scheduled-transfers";
import { formatMoney } from "@/lib/formatting/money";
import { MONEY_VISIBILITY_STORAGE_KEY } from "@/lib/money/constants";
import type { ScheduledTransfer } from "@/lib/scheduled-transfers/types";

function jsonResponse(body: unknown, options?: { ok?: boolean; status?: number }) {
  return {
    ok: options?.ok ?? true,
    status: options?.status ?? 200,
    json: async () => body,
  } as Response;
}

function scheduledTransfers() {
  return (
    <DataProvider>
      <ScheduledTransfers accountId="acc_123" potId="pot_456" />
    </DataProvider>
  );
}

const transfer: ScheduledTransfer = {
  setup_id: "setup_1",
  transfer_id: "transfer_1",
  status: "pending",
  created_at: "2026-09-01T08:15:00Z",
  executed_at: null,
  scheduled_for: "2026-10-01T09:30:00Z",
  interval: "monthly",
  type: "deposit",
  amount: 2500,
};

function scheduledTransfersPage(
  scheduledTransfers: (typeof transfer)[],
  pagination: { total?: number; limit?: number; offset?: number } = {},
) {
  return {
    scheduledTransfers,
    total: pagination.total ?? scheduledTransfers.length,
    limit: pagination.limit ?? 50,
    offset: pagination.offset ?? 0,
  };
}

describe("ScheduledTransfers", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("confirm", vi.fn(() => true));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    localStorage.removeItem(MONEY_VISIBILITY_STORAGE_KEY);
  });

  it("loads and displays scheduled transfers for the pot", async () => {
    vi.stubEnv("TZ", "Asia/Bangkok");
    fetchMock.mockResolvedValue(
      jsonResponse(scheduledTransfersPage([transfer])),
    );

    render(scheduledTransfers());

    const toggle = await screen.findByRole("button", {
      name: "Show details for transfer transfer_1",
    });
    const card = toggle.closest("li");
    expect(screen.queryByText(/^Transfer ID:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Setup ID:/)).not.toBeInTheDocument();
    expect(card).toHaveTextContent(`+${formatMoney(2500, "GBP")}`);
    expect(screen.getByText("pending")).toHaveAttribute("data-tone", "pending");
    expect(screen.getByText("Monthly deposit")).toBeInTheDocument();
    expect(screen.getByText("1st of month - 10:30 UK")).toBeInTheDocument();
    expect(screen.getByText(textContent(formatMoney(2500, "GBP")))).toBeInTheDocument();

    expect(card?.querySelector("time")).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Scheduled for")).toBeInTheDocument();
    expect(screen.getByText(/^Transfer ID:/)).toHaveTextContent("transfer_1");
    expect(screen.getByText(/^Setup ID:/)).toHaveTextContent("setup_1");
    expect(screen.queryByText("Interval")).not.toBeInTheDocument();
    expect(screen.queryByText("Type")).not.toBeInTheDocument();
    expect(screen.getByText("Created at")).toBeInTheDocument();
    expect(screen.queryByText("Executed at")).not.toBeInTheDocument();
    expect(screen.getByText("1 September 2026 - 09:15 UK")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Cancel transfer transfer_1" }),
    ).toBeInTheDocument();

    expect(screen.getByText("1 October 2026 - 16:30 Local")).toBeInTheDocument();
    expect(screen.getByText("1 October 2026 - 10:30 UK")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/accounts/acc_123/pots/pot_456/scheduled-transfers?status=completed%2Cpending%2Cfailed",
      { cache: "no-store" },
    );
  });

  it("debounces selected status filters for one second", async () => {
    fetchMock.mockResolvedValue(jsonResponse(scheduledTransfersPage([transfer])));

    render(scheduledTransfers());

    await screen.findByRole("button", {
      name: "Show details for transfer transfer_1",
    });
    const dropdown = screen.getByRole("button", {
      name: /status.*3 selected/i,
    });
    expect(dropdown).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(dropdown);
    expect(dropdown).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("checkbox", { name: "completed" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "pending" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "failed" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "cancelled" })).not.toBeChecked();

    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("checkbox", { name: "completed" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "cancelled" }));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(999);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/accounts/acc_123/pots/pot_456/scheduled-transfers?status=pending%2Cfailed%2Ccancelled",
      { cache: "no-store" },
    );
  });

  it("shows only the UK time when the local and UK times match", async () => {
    vi.stubEnv("TZ", "Europe/London");
    fetchMock.mockResolvedValue(
      jsonResponse(scheduledTransfersPage([transfer])),
    );

    render(scheduledTransfers());

    fireEvent.click(await screen.findByRole("button", {
      name: "Show details for transfer transfer_1",
    }));
    const ukDate = "1 October 2026 - 10:30 UK";

    expect(await screen.findByText(ukDate, { selector: "time" })).toHaveAttribute(
      "datetime",
      transfer.scheduled_for,
    );
    expect(screen.queryByText(/Local$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^UK:/)).not.toBeInTheDocument();
  });

  it("handles an empty response", async () => {
    fetchMock.mockResolvedValue(jsonResponse(scheduledTransfersPage([])));

    render(scheduledTransfers());

    expect(
      await screen.findByText("No scheduled transfers found."),
    ).toBeInTheDocument();
  });

  it("shows an accessible error when the response is invalid", async () => {
    fetchMock.mockResolvedValue(jsonResponse([], { ok: false, status: 502 }));

    render(scheduledTransfers());

    expect(
      await screen.findByText("Could not load scheduled transfers."),
    ).toHaveAttribute("role", "alert");
  });

  it("skips an occurrence, refreshes the list, and exposes skipped history", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    const successor = { ...transfer, transfer_id: "transfer_2", scheduled_for: "2026-11-01T09:30:00Z" };
    const skipped = { ...transfer, status: "skipped" };
    let finishSkip!: (response: Response) => void;
    fetchMock
      .mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([transfer])))
      .mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([transfer])))
      .mockImplementationOnce(() => new Promise((resolve) => { finishSkip = resolve; }))
      .mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([successor])))
      .mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([successor, skipped])));

    render(scheduledTransfers());

    fireEvent.click(await screen.findByRole("button", { name: "Show details for transfer transfer_1" }));
    const skip = screen.getByRole("button", { name: "Skip next transfer transfer_1" });
    fireEvent.click(skip);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(skip);
    expect(skip).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel transfer transfer_1" })).toBeDisabled();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "/api/accounts/acc_123/pots/pot_456/scheduled-transfers/setup_1/skip",
      { method: "POST", headers: { Accept: "application/json" } },
    );
    await act(async () => finishSkip(new Response(null, { status: 204 })));

    expect(await screen.findByRole("button", { name: "Show details for transfer transfer_2" })).toBeInTheDocument();
    expect(screen.getByText("Transfer skipped. The next occurrence is scheduled.")).toHaveAttribute("role", "status");
    expect(screen.queryByRole("button", { name: "Show details for transfer transfer_1" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /status.*3 selected/i }));
    const skippedFilter = screen.getByRole("checkbox", { name: "skipped" });
    expect(skippedFilter).not.toBeChecked();
    vi.useFakeTimers();
    fireEvent.click(skippedFilter);
    await act(async () => vi.advanceTimersByTimeAsync(1_000));
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/accounts/acc_123/pots/pot_456/scheduled-transfers?status=completed%2Cpending%2Cfailed%2Cskipped",
      { cache: "no-store" },
    );
    fireEvent.click(screen.getByRole("button", { name: "Show details for transfer transfer_1" }));
    expect(screen.queryByRole("button", { name: "Skip next transfer transfer_1" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel transfer transfer_1" })).not.toBeInTheDocument();
    confirm.mockRestore();
  });

  it("does not skip the successor when the displayed pending occurrence is stale", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const successor = { ...transfer, transfer_id: "transfer_2", scheduled_for: "2026-11-01T09:30:00Z" };
    fetchMock
      .mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([transfer])))
      .mockResolvedValue(jsonResponse(scheduledTransfersPage([successor])));

    render(scheduledTransfers());

    fireEvent.click(await screen.findByRole("button", { name: "Show details for transfer transfer_1" }));
    fireEvent.click(screen.getByRole("button", { name: "Skip next transfer transfer_1" }));

    expect(await screen.findByText("The transfer list has changed. Check the updated schedule before skipping.")).toHaveAttribute("role", "alert");
    expect(screen.getByRole("button", { name: "Show details for transfer transfer_2" })).toBeInTheDocument();
    expect(fetchMock.mock.calls.every(([, init]) => init?.method !== "POST")).toBe(true);
    confirm.mockRestore();
  });

  it.each([true, false])("rechecks the pending occurrence after session refresh (same transfer: %s)", async (stillPending) => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const successor = { ...transfer, transfer_id: "transfer_2", scheduled_for: "2026-11-01T09:30:00Z" };
    const nextPage = jsonResponse(scheduledTransfersPage([successor]));
    const transfersUrl = "/api/accounts/acc_123/pots/pot_456/scheduled-transfers";
    const skipUrl = `${transfersUrl}/setup_1/skip`;
    const pageUrl = `${transfersUrl}?status=completed%2Cpending%2Cfailed`;
    fetchMock
      .mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([transfer])))
      .mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([transfer])))
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(stillPending ? jsonResponse(scheduledTransfersPage([transfer])) : nextPage);
    if (stillPending) fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    fetchMock.mockResolvedValue(nextPage);

    render(scheduledTransfers());

    fireEvent.click(await screen.findByRole("button", { name: "Show details for transfer transfer_1" }));
    fireEvent.click(screen.getByRole("button", { name: "Skip next transfer transfer_1" }));

    expect(await screen.findByText(stillPending
      ? "Transfer skipped. The next occurrence is scheduled."
      : "The transfer list has changed. Check the updated schedule before skipping.",
    )).toBeInTheDocument();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      pageUrl, pageUrl, skipUrl, "/api/auth/refresh", pageUrl,
      ...(stillPending ? [skipUrl] : []),
      pageUrl,
    ]);
    confirm.mockRestore();
  });

  it("keeps the schedule when cancellation is declined", async () => {
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    fetchMock.mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([transfer])));

    render(scheduledTransfers());
    fireEvent.click(await screen.findByRole("button", { name: "Show details for transfer transfer_1" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel transfer transfer_1" }));

    expect(screen.getByRole("button", { name: "Cancel transfer transfer_1" })).toBeEnabled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("uses the refreshed status after cancelling a scheduled transfer", async () => {
    const cancelledTransfer = { ...transfer, status: "cancelled" };
    fetchMock
      .mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([transfer])))
      .mockResolvedValueOnce(jsonResponse(null, { status: 204 }))
      .mockResolvedValueOnce(
        jsonResponse(scheduledTransfersPage([cancelledTransfer])),
      );

    render(scheduledTransfers());

    fireEvent.click(
      await screen.findByRole("button", {
        name: "Show details for transfer transfer_1",
      }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Cancel transfer transfer_1" }),
    );

    expect(
      await screen.findByText("Scheduled transfer cancelled."),
    ).toHaveAttribute("role", "status");
    expect(window.confirm).toHaveBeenCalledWith(
      "Cancel this schedule? This transfer and all future repeats will stop.",
    );
    const toggle = screen.getByRole("button", {
      name: "Hide details for transfer transfer_1",
    });
    expect(screen.getByText(/^Transfer ID:/)).toHaveTextContent("transfer_1");
    expect(screen.getByText("cancelled")).toHaveAttribute("data-tone", "cancelled");
    expect(toggle.closest("li")).toHaveAttribute("data-status", "cancelled");
    expect(toggle.closest("li")).toHaveTextContent("cancelled");
    expect(toggle.closest("li")).toHaveTextContent("Scheduled for");
    expect(
      screen.queryByRole("button", { name: "Cancel transfer transfer_1" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("No scheduled transfers found."),
    ).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/accounts/acc_123/pots/pot_456/scheduled-transfers/setup_1",
      {
        method: "DELETE",
        headers: { Accept: "application/json" },
      },
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "/api/accounts/acc_123/pots/pot_456/scheduled-transfers?status=completed%2Cpending%2Cfailed",
      { cache: "no-store" },
    );
  });

  it("updates only the changed amount and refreshes the transfer list", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([transfer])))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([{ ...transfer, amount: 3200 }])));

    render(scheduledTransfers());
    fireEvent.click(await screen.findByRole("button", { name: "Show details for transfer transfer_1" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit transfer transfer_1" }));
    expect(screen.getByLabelText("Day of month")).toHaveTextContent("1st");
    expect(screen.getByLabelText("UK time")).toHaveValue("10:30");
    fireEvent.change(screen.getByLabelText("Amount (pence)"), { target: { value: "3200" } });
    expect(screen.getByRole("status", { name: "Value in pounds" })).toHaveTextContent("£32.00");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Scheduled transfer updated.")).toHaveAttribute("role", "status");
    expect(screen.getByText(textContent(formatMoney(3200, "GBP")))).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Edit scheduled transfer" })).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/accounts/acc_123/pots/pot_456/scheduled-transfers/setup_1",
      { method: "PATCH", headers: { Accept: "application/json", "Content-Type": "application/json" }, body: '{"amount":3200}' },
    );
  });

  it("keeps the hidden amount and month-end day when rescheduling from a later page", async () => {
    vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
    localStorage.setItem(MONEY_VISIBILITY_STORAGE_KEY, "true");
    const monthEnd = { ...transfer, month_end_offset: 0 as const, scheduled_for: "2026-12-31T09:30:00Z" };
    const replacement = { ...monthEnd, transfer_id: "transfer_2", scheduled_for: "2026-12-31T10:30:00Z" };
    let edited = false;
    fetchMock.mockImplementation(async (url, init) => {
      if (init?.method === "PATCH") {
        edited = true;
        return new Response(null, { status: 204 });
      }
      const offset = String(url).includes("offset=50") ? 50 : 0;
      const entries = offset === 0
        ? [edited ? replacement : { ...transfer, transfer_id: "page_one" }]
        : edited ? [] : [monthEnd];
      return jsonResponse(scheduledTransfersPage(entries, { total: 51, offset }));
    });

    render(<MoneyVisibilityProvider>{scheduledTransfers()}</MoneyVisibilityProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Next" }));
    fireEvent.click(await screen.findByRole("button", { name: "Show details for transfer transfer_1" }));
    const edit = screen.getByRole("button", { name: "Edit transfer transfer_1" });
    fireEvent.click(edit);
    expect(screen.getByLabelText("Amount (pence)")).toHaveValue("");
    expect(screen.getByLabelText("Day of month")).toHaveTextContent("Last day");
    fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(screen.getByRole("button", { name: "Edit transfer transfer_1" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Edit transfer transfer_1" }));
    fireEvent.change(screen.getByLabelText("UK time"), { target: { value: "10:30" } });
    expect(screen.getByText(/Next transfer:/)).toHaveTextContent("31 December 2026 - 10:30 UK");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByRole("button", { name: "Show details for transfer transfer_2" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenNthCalledWith(
      4,
      "/api/accounts/acc_123/pots/pot_456/scheduled-transfers/setup_1",
      expect.objectContaining({ method: "PATCH", body: '{"datetime":"2026-12-31T10:30:00+00:00"}' }),
    );
  });

  it.each([
    ["Second-to-last day", "2026-12-30T09:30:00+00:00", 1 as const],
    ["15th", "2026-12-15T09:30:00+00:00", null],
  ])("moves the next transfer onto the chosen day %s", async (day, datetime, monthEndOffset) => {
    vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
    const monthEnd = { ...transfer, month_end_offset: 0 as const, scheduled_for: "2026-12-31T09:30:00Z" };
    const replacement = { ...monthEnd, transfer_id: "transfer_2", month_end_offset: monthEndOffset, scheduled_for: datetime };
    fetchMock
      .mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([monthEnd])))
      .mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([monthEnd])))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([replacement])));

    render(scheduledTransfers());
    fireEvent.click(await screen.findByRole("button", { name: "Show details for transfer transfer_1" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit transfer transfer_1" }));
    fireEvent.click(screen.getByLabelText("Day of month"));
    fireEvent.click(screen.getByRole("option", { name: day }));
    expect(screen.getByText(/Next transfer:/)).toContainElement(document.querySelector(`time[datetime="${datetime}"]`));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByRole("button", { name: "Show details for transfer transfer_2" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "/api/accounts/acc_123/pots/pot_456/scheduled-transfers/setup_1",
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ datetime, month_end_offset: monthEndOffset }) }),
    );
  });

  it("moves a weekly transfer to another day in the pending week", async () => {
    vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
    // Wednesday 9 December, after a skip.
    const weekly = { ...transfer, interval: "weekly", scheduled_for: "2026-12-09T09:30:00Z" };
    const datetime = "2026-12-11T09:30:00+00:00";
    fetchMock
      .mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([weekly])))
      .mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([weekly])))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([{ ...weekly, transfer_id: "transfer_2", scheduled_for: datetime }])));

    render(scheduledTransfers());
    fireEvent.click(await screen.findByRole("button", { name: "Show details for transfer transfer_1" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit transfer transfer_1" }));
    expect(screen.getByLabelText("Day of week")).toHaveTextContent("Wednesday");
    fireEvent.click(screen.getByLabelText("Day of week"));
    fireEvent.click(screen.getByRole("option", { name: "Friday" }));
    expect(screen.getByText(/Next transfer:/)).toHaveTextContent("11 December 2026 - 09:30 UK");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByRole("button", { name: "Show details for transfer transfer_2" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "/api/accounts/acc_123/pots/pot_456/scheduled-transfers/setup_1",
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ datetime }) }),
    );
  });

  it("only offers a time when editing a daily transfer", async () => {
    vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
    const daily = { ...transfer, interval: "daily", scheduled_for: "2026-12-02T09:30:00Z" };
    fetchMock.mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([daily])));

    render(scheduledTransfers());
    fireEvent.click(await screen.findByRole("button", { name: "Show details for transfer transfer_1" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit transfer transfer_1" }));
    expect(screen.queryByLabelText(/Day of/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("UK time"), { target: { value: "08:00" } });

    expect(screen.getByText(/Next transfer:/)).toHaveTextContent("2 December 2026 - 08:00 UK");
  });

  it("does not reschedule from a stale card after the transfer was skipped elsewhere", async () => {
    vi.setSystemTime(new Date("2026-09-15T12:00:00Z"));
    const successor = { ...transfer, transfer_id: "transfer_2", scheduled_for: "2026-11-01T09:30:00Z" };
    fetchMock
      .mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([transfer])))
      .mockResolvedValue(jsonResponse(scheduledTransfersPage([successor])));

    render(scheduledTransfers());
    fireEvent.click(await screen.findByRole("button", { name: "Show details for transfer transfer_1" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit transfer transfer_1" }));
    fireEvent.change(screen.getByLabelText("UK time"), { target: { value: "11:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("The transfer list has changed. Check the updated schedule before editing.")).toHaveAttribute("role", "alert");
    expect(await screen.findByRole("button", { name: "Show details for transfer transfer_2" })).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);
  });

  it("refreshes after a conflict and removes the stale edit action", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([transfer])))
      .mockResolvedValueOnce(jsonResponse({ error: "edit_transfer_failed" }, { ok: false, status: 409 }))
      .mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([{ ...transfer, status: "completed" }])));

    render(scheduledTransfers());
    fireEvent.click(await screen.findByRole("button", { name: "Show details for transfer transfer_1" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit transfer transfer_1" }));
    fireEvent.change(screen.getByLabelText("Amount (pence)"), { target: { value: "3200" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Backend error: This schedule no longer has a pending transfer.")).toHaveAttribute("role", "alert");
    await waitFor(() => expect(screen.getByText("completed", { selector: "span" })).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
  });

  it.each([true, false])(
    "keeps the list unchanged until cancellation refresh completes (refresh succeeds: %s)",
    async (refreshSucceeds) => {
      let resolveRefresh!: (response: Response) => void;
      const refresh = new Promise<Response>((resolve) => {
        resolveRefresh = resolve;
      });
      fetchMock
        .mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([transfer])))
        .mockResolvedValueOnce(jsonResponse(null, { status: 204 }))
        .mockReturnValueOnce(refresh);

      render(scheduledTransfers());
      fireEvent.click(
        await screen.findByRole("button", {
          name: "Show details for transfer transfer_1",
        }),
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Cancel transfer transfer_1" }),
      );

      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
      expect(screen.getByText("pending")).toBeInTheDocument();
      expect(screen.getByText("Cancelling…")).toBeDisabled();
      expect(screen.queryByText("cancelled")).not.toBeInTheDocument();
      expect(screen.queryByText("No scheduled transfers found.")).not.toBeInTheDocument();
      expect(screen.queryByLabelText("Loading scheduled transfers")).not.toBeInTheDocument();

      await act(async () => {
        resolveRefresh(
          jsonResponse(scheduledTransfersPage([]), {
            ok: refreshSucceeds,
            status: refreshSucceeds ? 200 : 502,
          }),
        );
      });

      expect(await screen.findByText("Scheduled transfer cancelled.")).toBeInTheDocument();
      if (refreshSucceeds) {
        expect(screen.getByText("No scheduled transfers found.")).toBeInTheDocument();
        expect(screen.queryByText("pending")).not.toBeInTheDocument();
      } else {
        expect(screen.getByText("pending")).toBeInTheDocument();
        expect(screen.getByText("Could not load scheduled transfers.")).toHaveAttribute("role", "alert");
      }
    },
  );

  it("keeps a scheduled transfer visible when cancellation fails", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(scheduledTransfersPage([transfer])))
      .mockResolvedValueOnce(jsonResponse({}, { ok: false, status: 502 }));

    render(scheduledTransfers());

    fireEvent.click(
      await screen.findByRole("button", {
        name: "Show details for transfer transfer_1",
      }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Cancel transfer transfer_1" }),
    );

    expect(
      await screen.findByText("Backend error: Could not cancel the scheduled transfer. Please try again."),
    ).toHaveAttribute("role", "alert");
    expect(
      screen.getByRole("button", {
        name: "Hide details for transfer transfer_1",
      }),
    ).toBeInTheDocument();
  });

  it("styles terminal statuses and does not offer cancellation", async () => {
    const completedTransfer = {
      ...transfer,
      setup_id: "setup_2",
      transfer_id: "transfer_2",
      status: "completed",
      executed_at: "2020-01-01T09:31:00Z",
      scheduled_for: "2020-01-01T09:30:00Z",
    };
    const cancelledTransfer = {
      ...transfer,
      setup_id: "setup_3",
      transfer_id: "transfer_3",
      status: "cancelled",
    };
    const failedTransfer = {
      ...transfer,
      setup_id: "setup_4",
      transfer_id: "transfer_4",
      status: "failed",
      type: "withdraw",
    };
    fetchMock.mockResolvedValue(
      jsonResponse(
        scheduledTransfersPage([
          completedTransfer,
          cancelledTransfer,
          failedTransfer,
        ]),
      ),
    );

    render(scheduledTransfers());

    expect(await screen.findByText("completed")).toHaveAttribute(
      "data-tone",
      "completed",
    );
    const completedCard = screen
      .getByRole("button", {
        name: "Show details for transfer transfer_2",
      })
      .closest("li");
    expect(completedCard).not.toHaveTextContent(/left|ago|Executing soon|Calculating…/);
    expect(
      completedCard?.querySelector(
        'time[datetime="2020-01-01T09:31:00Z"]',
      ),
    ).not.toBeInTheDocument();
    expect(
      completedCard?.querySelector(
        'time[datetime="2020-01-01T09:30:00Z"]',
      ),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Show details for transfer transfer_2",
      }),
    );
    expect(
      Array.from(completedCard?.querySelectorAll("dt") ?? [], (term) =>
        term.textContent,
      ),
    ).toEqual(["Created at", "Executed at"]);
    expect(screen.getByText("Executed at")).toBeInTheDocument();
    expect(screen.queryByText("Scheduled for")).not.toBeInTheDocument();
    expect(
      completedCard?.querySelector(
        'time[datetime="2020-01-01T09:31:00Z"]',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("cancelled")).toHaveAttribute("data-tone", "cancelled");
    const cancelledCard = screen
      .getByRole("button", {
        name: "Show details for transfer transfer_3",
      })
      .closest("li");
    expect(cancelledCard).toHaveAttribute("data-status", "cancelled");
    expect(cancelledCard).toHaveTextContent("cancelled");
    expect(cancelledCard).not.toHaveTextContent("Scheduled for");
    expect(cancelledCard?.querySelector("time")).not.toBeInTheDocument();
    expect(cancelledCard).not.toHaveTextContent(/left|ago|Executing soon|Calculating…/);
    expect(screen.getByText("failed")).toHaveAttribute("data-tone", "failed");
    const failedCard = screen.getByRole("button", {
      name: "Show details for transfer transfer_4",
    }).closest("li");
    expect(failedCard?.querySelector("time")).not.toBeInTheDocument();
    expect(failedCard).not.toHaveTextContent(/left|ago|Executing soon|Calculating…/);
    expect(screen.getByText("Monthly withdrawal")).toBeInTheDocument();
    expect(
      screen
        .getByRole("button", {
          name: "Show details for transfer transfer_4",
        })
        .closest("li"),
    ).toHaveTextContent(`−${formatMoney(2500, "GBP")}`);
    fireEvent.click(screen.getByRole("button", {
      name: "Show details for transfer transfer_4",
    }));
    expect(failedCard).toHaveTextContent("Scheduled for");
    expect(failedCard?.querySelector(`time[datetime="${transfer.scheduled_for}"]`)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Cancel transfer/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Edit transfer/ })).toBeNull();
  });

  it("loads the next page of scheduled transfers", async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(
          scheduledTransfersPage([transfer], { total: 51, limit: 50 }),
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          scheduledTransfersPage([], { total: 51, limit: 50, offset: 50 }),
        ),
      );

    render(scheduledTransfers());

    fireEvent.click(await screen.findByRole("button", { name: "Next" }));

    expect(
      await screen.findByText("No scheduled transfers found."),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/accounts/acc_123/pots/pot_456/scheduled-transfers?status=completed%2Cpending%2Cfailed&limit=50&offset=50",
      { cache: "no-store" },
    );
    expect(screen.getByText("51–51 of 51")).toBeInTheDocument();
  });
});

function render(ui: ReactElement) {
  return testingRender(ui, { wrapper: ToastProvider });
}
