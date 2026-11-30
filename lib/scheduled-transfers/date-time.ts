import type { MonthEndOffset, MonthlyDay } from "./types";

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
  const [year, month, day] = ukDate.slice(0, 10).split("-").map(Number);
  if (day <= 28) return `day-${day}`;
  return `end-${(new Date(Date.UTC(year, month, 0)).getUTCDate() - day) as MonthEndOffset}`;
}

export function getTransferMonthlyDay(scheduledFor: string, monthEndOffset?: MonthEndOffset | null): MonthlyDay {
  return monthEndOffset == null
    ? `day-${Number(getUkDateTimeInput(scheduledFor).slice(8, 10))}`
    : `end-${monthEndOffset}`;
}

export function getNextMonthlyUkDateTime(after: Date, day: MonthlyDay, time: string) {
  if (!/^\d{2}:\d{2}$/.test(time)) return null;

  const offset = getMonthEndOffset(day);
  const [year, month] = formatInUk(after).slice(0, 7).split("-").map(Number);

  // The current month may have passed or lack the day, and the next may have a spring clock gap.
  for (let monthsAhead = 0; monthsAhead <= 3; monthsAhead++) {
    const lastDay = new Date(Date.UTC(year, month + monthsAhead, 0));
    const date = offset === null ? Number(day.slice(4)) : lastDay.getUTCDate() - offset;
    if (date > lastDay.getUTCDate()) continue;

    const ukDate = `${lastDay.toISOString().slice(0, 7)}-${String(date).padStart(2, "0")}`;
    const datetime = getUkDateTime(`${ukDate}T${time}`, after);
    if (datetime) return datetime;
  }

  return null;
}

// Keeps a rescheduled transfer in the pending occurrence's month when possible, so skipped months stay skipped.
export function getRescheduledMonthlyUkDateTime(scheduledFor: string, day: MonthlyDay, time: string, now: Date) {
  const monthStart = getUkDateTime(`${getUkDateTimeInput(scheduledFor).slice(0, 7)}-01T00:00`);
  const after = monthStart ? Math.max(now.getTime(), Date.parse(monthStart) - 1) : now.getTime();
  return getNextMonthlyUkDateTime(new Date(after), day, time);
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
