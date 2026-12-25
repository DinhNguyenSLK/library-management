import { describe, expect, it } from "vitest";
import {
  addDaysIso,
  addMonthsClamped,
  calculateCompletedAge,
  calculateCompensationVnd,
  computeRoundedPercentages,
  diffDaysIso,
  formatCompensationRatePercent,
  formatCurrencyVND,
  formatDateVN,
  formatIntegerVN,
  formatPercentVN,
  getTodayIsoVN,
  parseDateVN,
} from "@/lib/formatters";
import {
  isValidEmail,
  normalizeCollapsedWhitespace,
  parsePositiveVndInput,
} from "@/lib/validation";

describe("Vietnamese formatters", () => {
  it("formats valid ISO strings and Date objects to dd/MM/yyyy and rejects invalid dates", () => {
    expect(formatDateVN("2026-10-22")).toBe("22/10/2026");
    expect(formatDateVN("2024-02-29")).toBe("29/02/2024");
    expect(formatDateVN(new Date(2026, 4, 2))).toBe("02/05/2026");
    expect(formatDateVN(new Date(Number.NaN))).toBe("—");
    expect(formatDateVN("2025-02-29")).toBe("—");
    expect(formatDateVN(null)).toBe("—");
    expect(formatDateVN("invalid")).toBe("—");
  });

  it("computes getTodayIsoVN anchored to Asia/Ho_Chi_Minh (UTC+7) across UTC midnight crossover", () => {
    // 2026-05-01T16:59:59Z === 2026-05-01 23:59:59 UTC+7
    expect(getTodayIsoVN(new Date("2026-05-01T16:59:59Z"))).toBe("2026-05-01");
    // 2026-05-01T17:00:00Z === 2026-05-02 00:00:00 UTC+7
    expect(getTodayIsoVN(new Date("2026-05-01T17:00:00Z"))).toBe("2026-05-02");
    // 2026-05-01T20:00:00Z === 2026-05-02 03:00:00 UTC+7
    expect(getTodayIsoVN(new Date("2026-05-01T20:00:00Z"))).toBe("2026-05-02");
  });

  it("parses strict dd/MM/yyyy strings into ISO YYYY-MM-DD", () => {
    expect(parseDateVN("22/10/2004")).toBe("2004-10-22");
    expect(parseDateVN("29/02/2024")).toBe("2024-02-29");
    expect(parseDateVN("29/02/2025")).toBeNull();
    expect(parseDateVN("31/04/2026")).toBeNull();
    expect(parseDateVN("2026-10-22")).toBeNull();
  });

  it("formats integers, VND currency, and percentages using Vietnamese conventions", () => {
    expect(formatIntegerVN(0)).toBe("0");
    expect(formatIntegerVN(12500)).toBe("12.500");
    expect(formatCurrencyVND(30000)).toBe("30.000 đồng");
    expect(formatCurrencyVND(0)).toBe("0 đồng");
    expect(formatPercentVN(0)).toBe("0,00%");
    expect(formatPercentVN(42.86)).toBe("42,86%");
  });

  it("computes completed-year age (including Feb 29 leap-day), clamped month addition, and day diffs", () => {
    // Table 2.3 example & leap-day boundary.
    expect(calculateCompletedAge("1978-09-27", "2004-10-22")).toBe(26);
    expect(calculateCompletedAge("2008-02-29", "2026-02-28")).toBe(17);
    expect(calculateCompletedAge("2008-02-29", "2026-03-01")).toBe(18);
    expect(calculateCompletedAge("2008-02-29", "2024-02-29")).toBe(16);

    // Formulas (2.1) & (2.2) clamping.
    expect(addMonthsClamped("2004-10-22", 6)).toBe("2005-04-22");
    expect(addMonthsClamped("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsClamped("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonthsClamped("2026-08-31", 6)).toBe("2027-02-28");
    expect(addMonthsClamped("2023-08-31", 6)).toBe("2024-02-29");

    // Exact day difference.
    expect(diffDaysIso("2026-02-01", "2026-02-28")).toBe(27);
    expect(diffDaysIso("2026-02-28", "2026-02-28")).toBe(0);

    // Email validation.
    expect(isValidEmail("nmkhang@yahoo.com")).toBe(true);
    expect(isValidEmail("bad-email")).toBe(false);
    expect(isValidEmail("a..b@example.com")).toBe(false);

    // Book title/publisher normalization & positive VND parsing.
    expect(normalizeCollapsedWhitespace("  NXB   Trẻ\t")).toBe("NXB Trẻ");
    expect(parsePositiveVndInput("30000")).toBe(30000);
    expect(parsePositiveVndInput("30.000")).toBe(30000);
    expect(parsePositiveVndInput("0")).toBeNull();
    expect(parsePositiveVndInput("-5000")).toBeNull();
    expect(parsePositiveVndInput("30,5")).toBeNull();
    expect(parsePositiveVndInput("1.000.000.000.000")).toBeNull();

    // Formula (2.4) due date day addition & Formula (2.11) exact ROUND_HALF_UP compensation.
    expect(addDaysIso("2006-05-12", 4)).toBe("2006-05-16");
    expect(addDaysIso("2024-02-27", 4)).toBe("2024-03-02");
    expect(addDaysIso("2025-12-30", 4)).toBe("2026-01-03");
    expect(addDaysIso("invalid", 4)).toBeNull();

    expect(calculateCompensationVnd(30000, 1)).toBe(30000);
    expect(calculateCompensationVnd(33330, 1.25)).toBe(41663);
    expect(calculateCompensationVnd(33333, 0.5)).toBe(16667);
    expect(calculateCompensationVnd(30001, 1.5)).toBe(45002);
    expect(calculateCompensationVnd(33331, 0.5)).toBe(16666);
    expect(calculateCompensationVnd(30000, 0)).toBe(0);
    expect(calculateCompensationVnd(-1000, 1)).toBe(0);

    expect(formatCompensationRatePercent(1)).toBe("100%");
    expect(formatCompensationRatePercent(1.25)).toBe("125%");
    expect(formatCompensationRatePercent(0)).toBe("0%");
    expect(formatCompensationRatePercent(null)).toBe("—");

    // Largest-remainder rounded percentages always sum to 100 when total > 0.
    expect(computeRoundedPercentages([39, 1, 0])).toEqual([98, 2, 0]);
    expect(computeRoundedPercentages([1, 1, 1])).toEqual([34, 33, 33]);
    expect(computeRoundedPercentages([0, 0, 0])).toEqual([0, 0, 0]);
  });
});
