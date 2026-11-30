export const scheduledTransferStatuses = [
  "completed",
  "pending",
  "failed",
  "cancelled",
  "skipped",
] as const;

export const defaultScheduledTransferStatuses = [
  "completed",
  "pending",
  "failed",
] as const;

export type ScheduledTransferStatus =
  (typeof scheduledTransferStatuses)[number];

export type MonthEndOffset = 0 | 1 | 2 | 3;

// A fixed day of the month, or a day counted back from the month end.
export type MonthlyDay = `day-${number}` | `end-${MonthEndOffset}`;

export type ScheduleInterval = "daily" | "weekly" | "monthly";

// Day of the week as returned by Date#getUTCDay: "0" is Sunday.
export type Weekday = "0" | "1" | "2" | "3" | "4" | "5" | "6";

export type TransferSchedule =
  | { interval: "daily" }
  | { interval: "weekly"; weekday: Weekday }
  | { interval: "monthly"; day: MonthlyDay };

export type ScheduledTransfer = {
  setup_id: string;
  transfer_id: string;
  status: string;
  created_at: string;
  executed_at: string | null;
  scheduled_for: string;
  interval: string;
  month_end_offset?: MonthEndOffset | null;
  type: string;
  amount: number;
};

export type ScheduledTransfersPage = {
  scheduledTransfers: ScheduledTransfer[];
  total: number;
  limit: number;
  offset: number;
};

export type ScheduledTransferUpdate = {
  amount?: number;
  datetime?: string;
  month_end_offset?: MonthEndOffset | null;
};
