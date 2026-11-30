import type { MonthEndOffset, MonthlyDay, Weekday } from "./types";

export const monthEndLabels = [
  "Last day",
  "Second-to-last day",
  "Third-to-last day",
  "Fourth-to-last day",
] as const;

type MonthlyDayOption = { label: string; value: MonthlyDay };

const fixedDayOption = (day: number): MonthlyDayOption => ({ label: formatOrdinal(day), value: `day-${day}` });

export const monthlyDayOptions: readonly MonthlyDayOption[] = [
  ...Array.from({ length: 28 }, (_, index) => fixedDayOption(index + 1)),
  ...([3, 2, 1, 0] as const).map((offset) => ({ label: monthEndLabels[offset], value: `end-${offset}` as const })),
];

// Older schedules may repeat on a fixed 29th–31st, which new schedules express from the month end.
export function getMonthlyDayOptions(current: MonthlyDay) {
  if (monthlyDayOptions.some((option) => option.value === current)) return monthlyDayOptions;
  return [...monthlyDayOptions.slice(0, 28), fixedDayOption(Number(current.slice(4))), ...monthlyDayOptions.slice(28)];
}

export const weekdayOptions = [
  { label: "Monday", value: "1" },
  { label: "Tuesday", value: "2" },
  { label: "Wednesday", value: "3" },
  { label: "Thursday", value: "4" },
  { label: "Friday", value: "5" },
  { label: "Saturday", value: "6" },
  { label: "Sunday", value: "0" },
] as const satisfies readonly { label: string; value: Weekday }[];

function formatOrdinal(day: number) {
  const suffix = day >= 11 && day <= 13 ? "th" : (["th", "st", "nd", "rd"][day % 10] ?? "th");
  return `${day}${suffix}`;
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
      frequency = `${formatOrdinal(day)} of month`;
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
