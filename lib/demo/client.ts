import type { ConsoleClient } from "@/lib/console/types";
import { AppError } from "@/lib/errors/app-error";
import { defaultScheduledTransferStatuses, type ScheduledTransfer } from "@/lib/scheduled-transfers/types";
import { getEarliestUkDateTime } from "@/lib/scheduled-transfers/date-time";
import { getScheduledTransfersKey } from "@/lib/scheduled-transfers/keys";
import { getScheduledTransferUpdate, isMonthEndSchedule } from "@/lib/scheduled-transfers/validation";
import { demoAccounts, demoPotsByAccount, demoEmptyPotIds } from "./fixtures";
import { createDemoPaymentTriggers, isDemoPaymentTriggerUrl } from "./payment-triggers";

const demoStatuses = [...defaultScheduledTransferStatuses, "cancelled"];

function nextDemoOccurrence(pending: ScheduledTransfer, anchor: string) {
  const ukMinute = (value: string) => {
    const date = new Date(value);
    date.setUTCSeconds(0, 0);
    return getEarliestUkDateTime(date);
  };
  const [firstDate, time] = ukMinute(anchor).split("T");
  const requestedDay = Number(firstDate.slice(-2));
  // Use UTC for calendar arithmetic, then interpret the result as UK local time.
  const date = new Date(`${ukMinute(pending.scheduled_for).slice(0, 10)}T00:00:00Z`);
  const now = Date.now();
  let next: string;
  do {
    if (pending.interval === "monthly") {
      date.setUTCDate(1);
      date.setUTCMonth(date.getUTCMonth() + 1);
      const monthEnd = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0));
      date.setUTCDate(pending.month_end_offset == null
        ? Math.min(requestedDay, monthEnd.getUTCDate())
        : monthEnd.getUTCDate() - pending.month_end_offset);
    } else {
      date.setUTCDate(date.getUTCDate() + (pending.interval === "weekly" ? 7 : 1));
    }
    const local = `${date.toISOString().slice(0, 10)}T${time}`;
    // Prefer the first autumn occurrence. A spring-forward gap uses UTC.
    const summerTime = `${local}:00+01:00`;
    next = ukMinute(summerTime) === local ? summerTime : `${local}:00Z`;
  } while (Date.parse(next) <= now);
  return next;
}

// Each mounted demo owns its store. No network fallback or browser persistence.
export function createDemoClient(
  now = new Date(),
  { emptyHistory = false }: { emptyHistory?: boolean } = {},
): ConsoleClient {
  const transfers = new Map<string, ScheduledTransfer[]>();
  const editedDateTimes = new Map<string, string>();
  const paymentTriggers = createDemoPaymentTriggers(now);
  let nextId = 0;
  for (const account of demoAccounts) {
    for (const pot of demoPotsByAccount[account.id].filter((pot) => !pot.deleted)) {
      transfers.set(getScheduledTransfersKey(account.id, pot.id), emptyHistory || demoEmptyPotIds.has(pot.id) ? [] : Array.from({ length: 80 }, (_, index) => {
        const status = demoStatuses[index % demoStatuses.length];
        const scheduledFor = new Date(now.getTime() + (status === "pending" ? index + 1 : -index - 1) * 86_400_000).toISOString();
        return {
          setup_id: `demo_setup_${pot.id}_${index}`,
          transfer_id: `demo_transfer_${pot.id}_${index}`,
          status,
          created_at: new Date(now.getTime() - (index + 30) * 86_400_000).toISOString(),
          executed_at: status === "completed" || status === "failed" ? scheduledFor : null,
          scheduled_for: scheduledFor,
          interval: ["daily", "weekly", "monthly"][index % 3],
          type: index % 3 === 0 ? "withdraw" : "deposit",
          amount: (index + 1) * 100,
        };
      }));
    }
  }

  function potForUrl(url: string) {
    const parsed = new URL(url, "https://demo.invalid");
    const match = parsed.pathname.match(/^\/api\/accounts\/([^/]+)\/pots\/([^/]+)\/scheduled-transfers(?:\/([^/]+)(\/skip)?)?$/);
    if (!match) throw new Error("Demo route not found.");
    const accountId = decodeURIComponent(match[1]);
    if (!demoAccounts.some((account) => account.id === accountId)) throw new Error("Demo account not found.");
    const potId = decodeURIComponent(match[2]);
    const transfersKey = getScheduledTransfersKey(accountId, potId);
    if (!transfers.has(transfersKey)) throw new Error("Demo pot not found.");
    return { parsed, accountId, potId, transfersKey, setupId: match[3] ? decodeURIComponent(match[3]) : undefined, skip: Boolean(match[4]) };
  }

  function accountForUrl(url: string, resource: "balance" | "pots") {
    const parsed = new URL(url, "https://demo.invalid");
    const match = parsed.pathname.match(/^\/api\/accounts\/([^/]+)\/(balance|pots)$/);
    const account = match && match[2] === resource
      ? demoAccounts.find((candidate) => candidate.id === decodeURIComponent(match[1]))
      : undefined;
    if (!account) throw new Error("Demo account not found.");
    return account;
  }

  return {
    basePath: "/demo",
    fetchAccounts: async () => structuredClone(demoAccounts),
    fetchBalance: async (url) => {
      const account = accountForUrl(url, "balance");
      return structuredClone(account.balance_details!);
    },
    fetchPots: async (url) => {
      const account = accountForUrl(url, "pots");
      return structuredClone(demoPotsByAccount[account.id]);
    },
    fetchScheduledTransfers: async (url) => {
      const { parsed, transfersKey } = potForUrl(url);
      const statuses = parsed.searchParams.get("status")?.split(",") ?? demoStatuses;
      const filtered = transfers.get(transfersKey)!.filter((transfer) => statuses.includes(transfer.status));
      const limit = 50;
      const offset = Math.max(0, Number(parsed.searchParams.get("offset")) || 0);
      return { scheduledTransfers: structuredClone(filtered.slice(offset, offset + limit)), total: filtered.length, limit, offset };
    },
    fetchPaymentTriggers: paymentTriggers.fetchRules,
    fetchPaymentTriggerExecutions: paymentTriggers.fetchExecutions,
    request: async (url, init, operation) => {
      if (isDemoPaymentTriggerUrl(url)) return paymentTriggers.request(url, init, operation);
      const { accountId, potId, transfersKey, setupId, skip } = potForUrl(url);
      const entries = transfers.get(transfersKey)!;
      if (init.method === "POST" && setupId && skip) {
        const first = entries.findLast((transfer) => transfer.setup_id === setupId);
        if (!first) throw new AppError("backend", operation, "transfer_not_found", 404);
        const pending = entries.find((transfer) => transfer.setup_id === setupId && transfer.status === "pending");
        if (!pending) throw new AppError("backend", operation, "no_pending_transfer_to_skip", 409);
        const next = {
          ...pending,
          transfer_id: `demo_created_transfer_${++nextId}`,
          created_at: new Date().toISOString(),
          scheduled_for: nextDemoOccurrence(pending, editedDateTimes.get(setupId) ?? first.scheduled_for),
        };
        pending.status = "skipped";
        entries.unshift(next);
        return new Response(null, { status: 204 });
      }
      if (init.method === "DELETE" && setupId && !skip) {
        if (!entries.some((transfer) => transfer.setup_id === setupId && transfer.status === "pending")) {
          throw new AppError("backend", operation, "transfer_not_found", 404);
        }
        entries.forEach((transfer) => {
          if (transfer.setup_id === setupId && transfer.status === "pending") transfer.status = "cancelled";
        });
      } else if (init.method === "PATCH" && setupId && !skip && typeof init.body === "string") {
        const update = getScheduledTransferUpdate(JSON.parse(init.body));
        const transfer = entries.find((entry) => entry.setup_id === setupId && entry.status === "pending");
        if (!transfer) throw new AppError("backend", operation, "transfer_not_found", 404);
        const changesRepeat = update?.month_end_offset !== undefined && update.month_end_offset !== (transfer.month_end_offset ?? null);
        const monthEndOffset = update?.month_end_offset !== undefined ? update.month_end_offset : transfer.month_end_offset;
        const datetime = update?.datetime ?? transfer.scheduled_for;
        if (!update || (update.month_end_offset !== undefined && transfer.interval !== "monthly") ||
          (monthEndOffset != null && !isMonthEndSchedule(monthEndOffset, transfer.interval, datetime))) {
          throw new AppError("backend", operation, "invalid_transfer_update", 400);
        }
        if (update.datetime || changesRepeat) {
          editedDateTimes.set(setupId, datetime);
          transfer.status = "cancelled";
          entries.unshift({
            ...transfer,
            transfer_id: `demo_edited_transfer_${++nextId}`,
            status: "pending",
            created_at: new Date().toISOString(),
            scheduled_for: datetime,
            month_end_offset: monthEndOffset,
            amount: update.amount ?? transfer.amount,
          });
        } else if (update.amount !== undefined) {
          transfer.amount = update.amount;
        }
        return new Response(null, { status: 204 });
      } else if (init.method === "POST" && !setupId && typeof init.body === "string") {
        const payload: unknown = JSON.parse(init.body);
        if (typeof payload !== "object" || payload === null ||
          !("datetime" in payload) || typeof payload.datetime !== "string" || !Number.isFinite(Date.parse(payload.datetime)) || Date.parse(payload.datetime) < Date.now() ||
          !("amount" in payload) || typeof payload.amount !== "number" || !Number.isSafeInteger(payload.amount) || payload.amount <= 0 ||
          !("interval" in payload) || typeof payload.interval !== "string" || !["daily", "weekly", "monthly"].includes(payload.interval) ||
          !("type" in payload) || typeof payload.type !== "string" || !["deposit", "withdraw"].includes(payload.type) ||
          !("account_id" in payload) || payload.account_id !== accountId || !("pot_id" in payload) || payload.pot_id !== potId) {
          throw new AppError("backend", operation, "invalid_transfer", 400);
        }
        const monthEndOffset = "month_end_offset" in payload ? payload.month_end_offset : undefined;
        if (monthEndOffset !== undefined && !isMonthEndSchedule(monthEndOffset, payload.interval, payload.datetime)) {
          throw new AppError("backend", operation, "invalid_transfer", 400);
        }
        const id = ++nextId;
        entries.unshift({
          setup_id: `demo_created_setup_${id}`, transfer_id: `demo_created_transfer_${id}`,
          status: "pending", created_at: new Date().toISOString(), executed_at: null,
          scheduled_for: payload.datetime, interval: payload.interval, type: payload.type, amount: payload.amount,
          month_end_offset: monthEndOffset ?? null,
        });
      } else {
        throw new AppError("backend", operation, "unsupported_demo_request", 400);
      }
      return Response.json({ success: true });
    },
  };
}
