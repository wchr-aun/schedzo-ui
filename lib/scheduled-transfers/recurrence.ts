import type { MonthEndOffset } from "./types";

export const fixedMonthlyRepeatLabel = "Same date each month";

export const monthEndLabels = [
  "Last day",
  "Second-to-last day",
  "Third-to-last day",
  "Fourth-to-last day",
] as const;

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
