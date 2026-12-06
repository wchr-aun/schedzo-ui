import { describe, expect, it } from "vitest";
import { formatMoney, formatMoneyParts, formatPenceAsPounds, parsePoundsToPence } from "./money";

describe("money formatting", () => {
  it("preserves the sign and grouped integer while identifying decimals", () => {
    const parts = formatMoneyParts(-123_456, "GBP");
    expect(parts.map((part) => part.value).join("")).toBe(formatMoney(-123_456, "GBP"));
    expect(parts.find((part) => part.type === "minusSign")?.value).toBe("-");
    expect(parts.find((part) => part.type === "group")).toBeDefined();
    expect(parts.find((part) => part.type === "fraction")?.value).toBe("56");
  });

  it("supports currencies without decimals", () => {
    expect(formatMoneyParts(12_300, "JPY").some((part) => part.type === "fraction")).toBe(false);
  });

  it("keeps the fallback for invalid currencies", () => {
    expect(formatMoney(123, "invalid")).toBe("123 invalid");
  });

  it("parses pounds into whole pence without floating-point rounding", () => {
    expect(parsePoundsToPence("12")).toBe(1200);
    expect(parsePoundsToPence("0.29")).toBe(29);
    expect(parsePoundsToPence("12.5")).toBe(1250);
    expect(["", "0", "0.00", "1.234", "-1", "1e3", "."].map(parsePoundsToPence)).toEqual(Array(7).fill(null));
    expect(formatPenceAsPounds(1250)).toBe("12.50");
    expect(formatPenceAsPounds(5)).toBe("0.05");
  });
});
