import { getUkDateTimeInput, isMonthEndDate } from "./date-time";
import type { MonthEndOffset, ScheduledTransfer, ScheduledTransfersPage, ScheduledTransferUpdate } from "./types";

export function getScheduledTransferUpdate(value: unknown): ScheduledTransferUpdate | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (Object.keys(value).some((key) => key !== "amount" && key !== "datetime" && key !== "month_end_offset")) return null;

  const update: ScheduledTransferUpdate = {};
  if ("amount" in value) {
    if (typeof value.amount !== "number" || !Number.isSafeInteger(value.amount) || value.amount <= 0) return null;
    update.amount = value.amount;
  }
  if ("datetime" in value) {
    const { datetime } = value;
    if (
      typeof datetime !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00(?:Z|\+0[01]:00)$/.test(datetime) ||
      getUkDateTimeInput(datetime) !== datetime.slice(0, 16) ||
      Date.parse(datetime) <= Date.now()
    ) return null;
    update.datetime = datetime;
  }
  if ("month_end_offset" in value) {
    if (value.month_end_offset !== null && !isMonthEndOffset(value.month_end_offset)) return null;
    update.month_end_offset = value.month_end_offset;
  }

  return Object.keys(update).length === 0 ? null : update;
}

function isMonthEndOffset(value: unknown): value is MonthEndOffset {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

export function isMonthEndSchedule(offset: unknown, interval: string, datetime: string): offset is MonthEndOffset {
  return interval === "monthly" && isMonthEndOffset(offset) && isMonthEndDate(datetime, offset);
}

export function isScheduledTransfer(value: unknown): value is ScheduledTransfer {
  return (
    typeof value === "object" &&
    value !== null &&
    "setup_id" in value &&
    typeof value.setup_id === "string" &&
    Boolean(value.setup_id.trim()) &&
    "transfer_id" in value &&
    typeof value.transfer_id === "string" &&
    Boolean(value.transfer_id.trim()) &&
    "status" in value &&
    typeof value.status === "string" &&
    Boolean(value.status.trim()) &&
    "created_at" in value &&
    typeof value.created_at === "string" &&
    Boolean(value.created_at.trim()) &&
    "executed_at" in value &&
    (value.executed_at === null ||
      (typeof value.executed_at === "string" &&
        Boolean(value.executed_at.trim()))) &&
    "scheduled_for" in value &&
    typeof value.scheduled_for === "string" &&
    Boolean(value.scheduled_for.trim()) &&
    "interval" in value &&
    typeof value.interval === "string" &&
    Boolean(value.interval.trim()) &&
    (!("month_end_offset" in value) ||
      value.month_end_offset === null ||
      (value.interval === "monthly" && isMonthEndOffset(value.month_end_offset))) &&
    "type" in value &&
    typeof value.type === "string" &&
    Boolean(value.type.trim()) &&
    "amount" in value &&
    typeof value.amount === "number" &&
    Number.isInteger(value.amount)
  );
}

export function getScheduledTransfers(value: unknown): ScheduledTransfersPage | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !("scheduledTransfers" in value) ||
    !Array.isArray(value.scheduledTransfers) ||
    !value.scheduledTransfers.every(isScheduledTransfer) ||
    !("total" in value) ||
    typeof value.total !== "number" ||
    !Number.isSafeInteger(value.total) ||
    value.total < 0 ||
    !("limit" in value) ||
    typeof value.limit !== "number" ||
    !Number.isSafeInteger(value.limit) ||
    value.limit < 1 ||
    value.limit > 100 ||
    !("offset" in value) ||
    typeof value.offset !== "number" ||
    !Number.isSafeInteger(value.offset) ||
    value.offset < 0
  ) {
    return null;
  }

  return {
    scheduledTransfers: value.scheduledTransfers,
    total: value.total,
    limit: value.limit,
    offset: value.offset,
  };
}
