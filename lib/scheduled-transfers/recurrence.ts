import type { MonthEndOffset } from "./types";

export const monthEndLabels = [
  "Last day",
  "Second-to-last day",
  "Third-to-last day",
  "Fourth-to-last day",
] as const;

export const monthlyRepeatOptions = [
  {label: "Same date each month", value: "fixed"},
  {label: monthEndLabels[0], value: "0", offset: 0},
  {label: monthEndLabels[1], value: "1", offset: 1},
  {label: monthEndLabels[2], value: "2", offset: 2},
  {label: monthEndLabels[3], value: "3", offset: 3},
] as const;

export type MonthlyRepeat = (typeof monthlyRepeatOptions)[number]["value"];

export function getMonthlyRepeat(offset?: MonthEndOffset | null): MonthlyRepeat {
  return offset == null ? "fixed" : `${offset}`;
}

export function getMonthEndOffset(repeat: MonthlyRepeat): MonthEndOffset | null {
  return repeat === "fixed" ? null : (Number(repeat) as MonthEndOffset);
}

const ukRecurrenceFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  day: "numeric",
  weekday: "long",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function getTransferRecurrence(
  scheduledFor: string,
  interval: string,
  monthEndOffset?: MonthEndOffset | null,
) {
  const date = new Date(scheduledFor);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  const parts = Object.fromEntries(
    ukRecurrenceFormatter.formatToParts(date).map((part) => [part.type, part.value]),
  );
  const day = Number(parts.day);
  let frequency: string;

  switch (interval) {
    case "monthly": {
      if (monthEndOffset != null) {
        frequency = `${monthEndLabels[monthEndOffset]} of the month`;
        break;
      }
      const suffix = day >= 11 && day <= 13
        ? "th"
        : (["th", "st", "nd", "rd"][day % 10] ?? "th");
      frequency = `${day}${suffix} of month`;
      break;
    }
    case "weekly":
      frequency = `Every ${parts.weekday}`;
      break;
    case "daily":
      frequency = "Everyday";
      break;
    default:
      return null;
  }

  return {
    frequency,
    time: `${parts.hour}:${parts.minute} UK`,
  };
}
