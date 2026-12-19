/**
 * Vietnamese display and parsing utilities (`dd/MM/yyyy`, dot-separated VND, `0,00%`).
 */

const viIntegerFormatter = new Intl.NumberFormat("vi-VN", {
  maximumFractionDigits: 0,
});

const viPercentFormatter = new Intl.NumberFormat("vi-VN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Format an ISO `YYYY-MM-DD` string or `Date` to `dd/MM/yyyy`; returns `"—"` if invalid. */
export function formatDateVN(value: string | Date | null | undefined): string {
  if (!value) {
    return "—";
  }
  if (typeof value === "string") {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
    if (!match) {
      return "—";
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      return "—";
    }
    return `${match[3]}/${match[2]}/${match[1]}`;
  }

  if (Number.isNaN(value.getTime())) {
    return "—";
  }
  const day = String(value.getDate()).padStart(2, "0");
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const year = String(value.getFullYear()).padStart(4, "0");
  return `${day}/${month}/${year}`;
}

/** Parse a `dd/MM/yyyy` string into strict ISO `YYYY-MM-DD`, or `null` if invalid calendar date. */
export function parseDateVN(input: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(input.trim());
  if (!match) {
    return null;
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return `${match[3]}-${match[2]}-${match[1]}`;
}

/** Format whole integers with Vietnamese dot thousands separator (e.g., `12.500`). */
export function formatIntegerVN(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "0";
  }
  return viIntegerFormatter.format(Math.trunc(value));
}

const VND_UNIT = "đồng";

/** Format integer VND currency with `" đồng"` suffix (e.g., `"30.000 đồng"`). */
export function formatCurrencyVND(value: number | null | undefined): string {
  return `${formatIntegerVN(value)} ${VND_UNIT}`;
}

/** Format percentage value (0..100) with Vietnamese comma decimals (e.g., `"42,86%"`). */
export function formatPercentVN(value: number | null | undefined): string {
  const safe = value === null || value === undefined || !Number.isFinite(value) ? 0 : value;
  return `${viPercentFormatter.format(safe)}%`;
}
