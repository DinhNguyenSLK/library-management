import { describe, expect, it } from "vitest";
import {
  formatCurrencyVND,
  formatDateVN,
  formatIntegerVN,
  formatPercentVN,
  parseDateVN,
} from "@/lib/formatters";

describe("Vietnamese formatters", () => {
  it("formats valid ISO dates to dd/MM/yyyy and rejects invalid dates", () => {
    expect(formatDateVN("2026-10-22")).toBe("22/10/2026");
    expect(formatDateVN("2024-02-29")).toBe("29/02/2024");
    expect(formatDateVN("2025-02-29")).toBe("—");
    expect(formatDateVN(null)).toBe("—");
    expect(formatDateVN("invalid")).toBe("—");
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
});
