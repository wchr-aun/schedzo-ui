import type { MonthEndOffset, MonthlyDay, ScheduledTransfer, ScheduleInterval, TransferSchedule, Weekday } from "./types";

const ukDateTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function formatInUk(date: Date) {
  const parts = Object.fromEntries(
    ukDateTimeFormatter
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );

  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export function getEarliestUkDateTime(date: Date) {
  const nextMinute = new Date(Math.ceil(date.getTime() / 60_000) * 60_000);
  return formatInUk(nextMinute);
}

export function getUkDateTimeInput(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : formatInUk(date);
}

export function getUkDateTime(value: string, after?: Date) {
  if (!/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.test(value)) {
    return null;
  }

  const offsets = after ? ["+01:00", "+00:00"] : ["+00:00", "+01:00"];
  for (const offset of offsets) {
    const datetime = `${value}:00${offset}`;
    const instant = new Date(datetime);

    if (
      !Number.isNaN(instant.getTime()) &&
      (!after || instant > after) &&
      formatInUk(instant) === value
    ) {
      return datetime;
    }
  }

  return null;
}

export function isMonthEndDate(datetime: string, offset: MonthEndOffset) {
  const instant = new Date(datetime);
  if (Number.isNaN(instant.getTime())) return false;

  const [year, month, day] = formatInUk(instant).slice(0, 10).split("-").map(Number);
  return day === new Date(Date.UTC(year, month, 0)).getUTCDate() - offset;
}

export function getMonthEndOffset(day: MonthlyDay): MonthEndOffset | null {
  return day.startsWith("end-") ? (Number(day.slice(4)) as MonthEndOffset) : null;
}

// Days 29–31 are expressed from the month end so every month has the chosen day.
export function getMonthlyDayForUkDate(ukDate: string): MonthlyDay {
  const day = Number(ukDate.slice(8, 10));
  return day <= 28 ? `day-${day}` : `end-${(getDaysInUkMonth(ukDate) - day) as MonthEndOffset}`;
}

export function getWeekdayForUkDate(ukDate: string): Weekday {
  return `${new Date(`${ukDate.slice(0, 10)}T00:00:00Z`).getUTCDay()}` as Weekday;
}

export function getScheduleForUkDate(interval: ScheduleInterval, ukDate: string): TransferSchedule {
  switch (interval) {
    case "daily": return { interval };
    case "weekly": return { interval, weekday: getWeekdayForUkDate(ukDate) };
    case "monthly": return { interval, day: getMonthlyDayForUkDate(ukDate) };
  }
}

// The saved repeat rule, or null for an interval this UI cannot edit.
export function getTransferSchedule(transfer: Pick<ScheduledTransfer, "interval" | "month_end_offset" | "scheduled_for">): TransferSchedule | null {
  const ukDate = getUkDateTimeInput(transfer.scheduled_for).slice(0, 10);
  if (!ukDate) return null;

  switch (transfer.interval) {
    case "daily":
    case "weekly":
      return getScheduleForUkDate(transfer.interval, ukDate);
    case "monthly":
      return {
        interval: "monthly",
        day: transfer.month_end_offset == null ? `day-${Number(ukDate.slice(8, 10))}` : `end-${transfer.month_end_offset}`,
      };
    default:
      return null;
  }
}

export function getNextScheduledUkDateTime(after: Date, schedule: TransferSchedule, time: string) {
  if (!/^\d{2}:\d{2}$/.test(time)) return null;

  const start = formatInUk(after).slice(0, 10);
  // Look far enough ahead to skip a missing day, such as 31st in a short month, or a spring clock gap.
  const days = { daily: 3, weekly: 15, monthly: 124 }[schedule.interval];
  for (let index = 0; index < days; index++) {
    const ukDate = addUkDays(start, index);
    if (!isScheduledUkDate(ukDate, schedule)) continue;

    const datetime = getUkDateTime(`${ukDate}T${time}`, after);
    if (datetime) return datetime;
  }

  return null;
}

// Keeps a rescheduled transfer in the pending occurrence's day, week, or month when that is still ahead,
// so skipped occurrences stay skipped.
export function getRescheduledUkDateTime(scheduledFor: string, schedule: TransferSchedule, time: string, now: Date) {
  const pendingDate = getUkDateTimeInput(scheduledFor).slice(0, 10);
  let after = now.getTime();

  if (pendingDate) {
    const periodStart = schedule.interval === "daily"
      ? pendingDate
      : schedule.interval === "weekly"
        ? addUkDays(pendingDate, -((Number(getWeekdayForUkDate(pendingDate)) + 6) % 7))
        : `${pendingDate.slice(0, 7)}-01`;
    const start = getUkDateTime(`${periodStart}T00:00`);
    if (start) after = Math.max(after, Date.parse(start) - 1);
  }

  return getNextScheduledUkDateTime(new Date(after), schedule, time);
}

function isScheduledUkDate(ukDate: string, schedule: TransferSchedule) {
  switch (schedule.interval) {
    case "daily":
      return true;
    case "weekly":
      return getWeekdayForUkDate(ukDate) === schedule.weekday;
    case "monthly": {
      const offset = getMonthEndOffset(schedule.day);
      const day = Number(ukDate.slice(8, 10));
      return offset === null ? day === Number(schedule.day.slice(4)) : day === getDaysInUkMonth(ukDate) - offset;
    }
  }
}

function addUkDays(ukDate: string, days: number) {
  const [year, month, day] = ukDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function getDaysInUkMonth(ukDate: string) {
  const [year, month] = ukDate.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function formatDisplayDate(date: Date, timeZone?: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date).map((part) => [part.type, part.value]),
  );

  return `${parts.day} ${parts.month} ${parts.year} - ${parts.hour}:${parts.minute}`;
}

export function formatLocalDateTime(datetime: string) {
  return `${formatDisplayDate(new Date(datetime))} Local`;
}

export function getScheduledDateTimes(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  const local = formatDisplayDate(date);
  const uk = formatDisplayDate(date, "Europe/London");

  return {
    local: `${local} Local`,
    uk: `${uk} UK`,
    localMatchesUk: local === uk,
  };
}

export function getTimeUntil(
  value: string,
  now = Date.now(),
  status?: string,
) {
  const scheduledTime = new Date(value).getTime();

  if (Number.isNaN(scheduledTime)) {
    return "Schedule unavailable";
  }

  const difference = scheduledTime - now;
  const isPast = difference < 0;
  const duration = Math.abs(difference);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (status === "pending" && difference < minute) {
    return "Executing soon";
  }

  if (duration < minute) {
    return status === "completed" ? "Just completed" : "Just now";
  }

  const suffix = isPast ? "ago" : "left";

  if (duration >= 2 * day) {
    return `${Math.floor(duration / day)}d ${suffix}`;
  }

  if (duration >= day) {
    const hours = Math.floor((duration - day) / hour);
    return `1d ${hours}h ${suffix}`;
  }

  if (duration >= hour) {
    const hours = Math.floor(duration / hour);
    const minutes = Math.floor((duration % hour) / minute);
    return `${hours}h ${minutes}m ${suffix}`;
  }

  return `${Math.floor(duration / minute)}m ${suffix}`;
}
