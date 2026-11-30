import { afterEach, describe, expect, it, vi } from "vitest";
import { formatLocalDateTime, getMonthlyDayForUkDate, getNextScheduledUkDateTime, getRescheduledUkDateTime, getScheduledDateTimes, getTimeUntil, getTransferSchedule } from "./date-time";

describe("getNextScheduledUkDateTime", () => {
  it.each([
    ["2030-04-01T08:30:00Z", 0, "2030-04-30T09:30:00+01:00"],
    ["2030-06-29T08:31:00Z", 1, "2030-07-30T09:30:00+01:00"],
    ["2032-01-28T09:31:00Z", 3, "2032-02-26T09:30:00+00:00"],
    ["2030-12-30T09:31:00Z", 1, "2031-01-30T09:30:00+00:00"],
    ["2030-06-29T23:30:00Z", 1, "2030-07-30T09:30:00+01:00"],
  ] as const)("picks the next month-end UK date after %s at offset %i", (now, offset, expected) => {
    expect(getNextScheduledUkDateTime(new Date(now), { interval: "monthly", day: `end-${offset}` }, "09:30")).toBe(expected);
  });

  it.each([
    ["2030-04-01T08:29:00Z", "day-1", "2030-04-01T09:30:00+01:00"],
    ["2030-04-01T08:30:00Z", "day-1", "2030-05-01T09:30:00+01:00"],
    ["2030-12-20T12:00:00Z", "day-5", "2031-01-05T09:30:00+00:00"],
    ["2031-01-31T12:00:00Z", "day-30", "2031-03-30T09:30:00+01:00"],
  ] as const)("picks the next fixed UK date after %s on %s", (now, day, expected) => {
    expect(getNextScheduledUkDateTime(new Date(now), { interval: "monthly", day: day }, "09:30")).toBe(expected);
  });

  it.each([
    ["2030-02-28T02:00:00Z", "2030-04-30T01:30:00+01:00"],
    ["2027-10-31T00:00:00Z", "2027-10-31T01:30:00+01:00"],
    ["2027-10-31T00:45:00Z", "2027-10-31T01:30:00+00:00"],
  ])("uses the first valid occurrence of 01:30 after %s", (now, expected) => {
    expect(getNextScheduledUkDateTime(new Date(now), { interval: "monthly", day: "end-0" }, "01:30")).toBe(expected);
  });

  it.each([
    ["2026-10-01T08:29:00Z", "2026-10-01T09:30:00+01:00"],
    ["2026-10-01T08:30:00Z", "2026-10-02T09:30:00+01:00"],
    ["2027-03-27T12:00:00Z", "2027-03-28T09:30:00+01:00"],
  ])("picks the next daily UK time after %s", (now, expected) => {
    expect(getNextScheduledUkDateTime(new Date(now), { interval: "daily" }, "09:30")).toBe(expected);
  });

  it.each([
    ["2026-10-01T08:29:00Z", "4", "2026-10-01T09:30:00+01:00"],
    ["2026-10-01T08:30:00Z", "4", "2026-10-08T09:30:00+01:00"],
    ["2026-10-01T08:30:00Z", "1", "2026-10-05T09:30:00+01:00"],
    ["2026-10-24T12:00:00Z", "0", "2026-10-25T09:30:00+00:00"],
  ] as const)("picks the next weekly UK date after %s on weekday %s", (now, weekday, expected) => {
    expect(getNextScheduledUkDateTime(new Date(now), { interval: "weekly", weekday }, "09:30")).toBe(expected);
  });

  it("skips a weekly day whose time falls in the spring clock gap", () => {
    expect(getNextScheduledUkDateTime(new Date("2027-03-27T12:00:00Z"), { interval: "weekly", weekday: "0" }, "01:30"))
      .toBe("2027-04-04T01:30:00+01:00");
  });

  it("rejects an incomplete time", () => {
    expect(getNextScheduledUkDateTime(new Date("2030-04-01T08:30:00Z"), { interval: "monthly", day: "day-1" }, "")).toBeNull();
  });
});

describe("getMonthlyDayForUkDate", () => {
  it.each([
    ["2026-11-28", "day-28"],
    ["2026-11-30", "end-0"],
    ["2026-12-29", "end-2"],
    ["2028-02-29", "end-0"],
  ] as const)("maps %s to %s", (date, expected) => {
    expect(getMonthlyDayForUkDate(date)).toBe(expected);
  });
});

describe("getRescheduledUkDateTime", () => {
  const now = new Date("2026-11-30T12:00:00Z");

  it("keeps a skipped month skipped", () => {
    expect(getRescheduledUkDateTime("2027-01-15T09:30:00Z", { interval: "monthly", day: "day-15" }, "08:00", now))
      .toBe("2027-01-15T08:00:00+00:00");
  });

  it("moves to the next month when the new day has passed in the pending month", () => {
    expect(getRescheduledUkDateTime("2026-12-31T09:30:00Z", { interval: "monthly", day: "day-1" }, "09:30", new Date("2026-12-20T12:00:00Z")))
      .toBe("2027-01-01T09:30:00+00:00");
  });

  it("keeps a weekly transfer in the pending week", () => {
    // Pending Wednesday 9 December after a skip; Monday of that week is still ahead.
    expect(getRescheduledUkDateTime("2026-12-09T09:30:00Z", { interval: "weekly", weekday: "1" }, "09:30", now))
      .toBe("2026-12-07T09:30:00+00:00");
  });

  it("keeps a daily transfer on the pending day", () => {
    expect(getRescheduledUkDateTime("2026-12-02T09:30:00Z", { interval: "daily" }, "08:00", now))
      .toBe("2026-12-02T08:00:00+00:00");
  });

  it("includes midnight on the first day of a summer month", () => {
    expect(getRescheduledUkDateTime("2027-07-20T09:30:00Z", { interval: "monthly", day: "day-1" }, "00:30", now))
      .toBe("2027-07-01T00:30:00+01:00");
  });
});

describe("display date formatting", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("uses day-first dates, full month names, and 24-hour UK and local times", () => {
    vi.stubEnv("TZ", "Asia/Bangkok");
    expect(getScheduledDateTimes("2026-10-01T09:30:00Z")).toEqual({
      uk: "1 October 2026 - 10:30 UK",
      local: "1 October 2026 - 16:30 Local",
      localMatchesUk: false,
    });
    expect(formatLocalDateTime("2026-10-01T09:30:00Z")).toBe(
      "1 October 2026 - 16:30 Local",
    );
  });

  it("formats midnight as 00:00 and recognizes matching winter UK times", () => {
    vi.stubEnv("TZ", "Europe/London");
    expect(getScheduledDateTimes("2026-12-01T00:00:00Z")).toEqual({
      uk: "1 December 2026 - 00:00 UK",
      local: "1 December 2026 - 00:00 Local",
      localMatchesUk: true,
    });
  });

  it("handles invalid scheduled dates", () => {
    expect(getScheduledDateTimes("invalid")).toBeNull();
  });
});

describe("getTimeUntil", () => {
  const now = new Date("2026-10-01T09:30:00Z").getTime();

  it("shows only days when execution is at least two days away", () => {
    expect(getTimeUntil("2026-10-03T12:45:00Z", now)).toBe("2d left");
  });

  it("shows days and hours between one and two days", () => {
    expect(getTimeUntil("2026-10-02T14:45:00Z", now)).toBe("1d 5h left");
  });

  it("shows hours and minutes between one hour and one day", () => {
    expect(getTimeUntil("2026-10-01T12:45:00Z", now)).toBe("3h 15m left");
  });

  it("shows only minutes between one minute and one hour", () => {
    expect(getTimeUntil("2026-10-01T10:15:00Z", now)).toBe("45m left");
  });

  it("describes scheduled times that have passed", () => {
    expect(getTimeUntil("2026-10-01T08:15:00Z", now)).toBe("1h 15m ago");
  });

  it("shows executing soon for pending transfers that are imminent", () => {
    expect(getTimeUntil("2026-10-01T09:30:30Z", now, "pending")).toBe(
      "Executing soon",
    );
  });

  it("shows executing soon for pending transfers that are overdue", () => {
    expect(getTimeUntil("2026-10-01T06:30:00Z", now, "pending")).toBe(
      "Executing soon",
    );
  });

  it("still shows elapsed time for completed transfers", () => {
    expect(getTimeUntil("2026-10-01T06:30:00Z", now, "completed")).toBe(
      "3h 0m ago",
    );
    expect(getTimeUntil("2026-10-01T09:29:30Z", now, "completed")).toBe(
      "Just completed",
    );
  });

  it("handles invalid dates", () => {
    expect(getTimeUntil("not-a-date", now)).toBe("Schedule unavailable");
  });
});

describe("getTransferSchedule", () => {
  it.each([
    [{ interval: "daily", scheduled_for: "2026-12-02T09:30:00Z" }, { interval: "daily" }],
    [{ interval: "weekly", scheduled_for: "2026-12-02T09:30:00Z" }, { interval: "weekly", weekday: "3" }],
    [{ interval: "monthly", scheduled_for: "2026-12-30T09:30:00Z" }, { interval: "monthly", day: "day-30" }],
    [{ interval: "monthly", scheduled_for: "2026-12-30T09:30:00Z", month_end_offset: 1 as const }, { interval: "monthly", day: "end-1" }],
    [{ interval: "yearly", scheduled_for: "2026-12-30T09:30:00Z" }, null],
  ])("reads the saved rule from %o", (transfer, expected) => {
    expect(getTransferSchedule(transfer)).toEqual(expected);
  });
});
