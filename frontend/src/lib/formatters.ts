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

function parseIsoParts(iso: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) {
    return null;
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
    return null;
  }
  return { year, month, day };
}

/** Return today's ISO `YYYY-MM-DD` date anchored to `Asia/Ho_Chi_Minh` (`UTC+7`). */
export function getTodayIsoVN(now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const year = parts.find((p) => p.type === "year")?.value;
    const month = parts.find((p) => p.type === "month")?.value;
    const day = parts.find((p) => p.type === "day")?.value;
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    // Fallback to local clock if runtime lacks IANA timezone data.
  }
  const y = String(now.getFullYear()).padStart(4, "0");
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Compute completed-year age ("số năm tròn") from `birthIso` to `referenceIso`,
 * matching Python's tuple comparison (including Feb 29 leap-day rules).
 */
export function calculateCompletedAge(
  birthIso: string,
  referenceIso: string
): number | null {
  const birth = parseIsoParts(birthIso);
  const ref = parseIsoParts(referenceIso);
  if (!birth || !ref) {
    return null;
  }
  const beforeBirthday =
    ref.month < birth.month || (ref.month === birth.month && ref.day < birth.day);
  return ref.year - birth.year - (beforeBirthday ? 1 : 0);
}

/**
 * Add calendar months with end-of-month clamping matching `dateutil.relativedelta`
 * for Formulas (2.1) and (2.2).
 */
export function addMonthsClamped(baseIso: string, months: number): string | null {
  const base = parseIsoParts(baseIso);
  if (!base || !Number.isInteger(months)) {
    return null;
  }
  const totalMonths = base.year * 12 + (base.month - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12 + 1;
  const lastDayOfMonth = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const targetDay = Math.min(base.day, lastDayOfMonth);

  const y = String(targetYear).padStart(4, "0");
  const m = String(targetMonth).padStart(2, "0");
  const d = String(targetDay).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Return exact calendar day difference (`endIso - startIso`) in UTC days. */
export function diffDaysIso(startIso: string, endIso: string): number | null {
  const start = parseIsoParts(startIso);
  const end = parseIsoParts(endIso);
  if (!start || !end) {
    return null;
  }
  const startMs = Date.UTC(start.year, start.month - 1, start.day);
  const endMs = Date.UTC(end.year, end.month - 1, end.day);
  return Math.round((endMs - startMs) / 86_400_000);
}

/**
 * Add calendar days to an ISO `YYYY-MM-DD` date using UTC arithmetic (Formula 2.4).
 */
export function addDaysIso(baseIso: string, days: number): string | null {
  const base = parseIsoParts(baseIso);
  if (!base || !Number.isInteger(days)) {
    return null;
  }
  const target = new Date(Date.UTC(base.year, base.month - 1, base.day + days));
  const y = String(target.getUTCFullYear()).padStart(4, "0");
  const m = String(target.getUTCMonth() + 1).padStart(2, "0");
  const d = String(target.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Compute Formula (2.11) compensation fee `ROUND_HALF_UP(TriGia * TiLeBoiThuong)`
 * using exact integer/BigInt math matching backend `Decimal.quantize(ROUND_HALF_UP)`.
 */
export function calculateCompensationVnd(price: number, compRate: number): number {
  if (!Number.isFinite(price) || !Number.isFinite(compRate) || price <= 0 || compRate <= 0) {
    return 0;
  }
  const priceInt = BigInt(Math.trunc(price));
  const rateCents = BigInt(Math.round(compRate * 100));
  return Number((priceInt * rateCents + 50n) / 100n);
}

/**
 * Format decimal compensation rate (`NUMERIC(5,2)`, e.g. `1 -> "100%"`, `1.25 -> "125%"`).
 */
export function formatCompensationRatePercent(compRate: number | null | undefined): string {
  if (compRate === null || compRate === undefined || !Number.isFinite(compRate)) {
    return "—";
  }
  return `${formatIntegerVN(Math.round(compRate * 100))}%`;
}

/**
 * Round non-negative counts into integer percentages that always sum to `100`
 * (using the largest-remainder / Hamilton method) when the total is positive.
 */
export function computeRoundedPercentages(counts: readonly number[]): number[] {
  const sanitized = counts.map((value) =>
    Number.isFinite(value) && value > 0 ? value : 0
  );
  const total = sanitized.reduce((sum, value) => sum + value, 0);
  if (total <= 0) {
    return sanitized.map(() => 0);
  }

  const shares = sanitized.map((count, index) => {
    const exact = (count / total) * 100;
    const floored = Math.floor(exact);
    return {
      index,
      count,
      floored,
      remainder: exact - floored,
    };
  });

  let remaining = 100 - shares.reduce((sum, item) => sum + item.floored, 0);
  const ranked = [...shares].sort(
    (a, b) =>
      b.remainder - a.remainder || b.count - a.count || a.index - b.index
  );

  const result = shares.map((item) => item.floored);
  for (let i = 0; i < ranked.length && remaining > 0; i += 1) {
    result[ranked[i].index] += 1;
    remaining -= 1;
  }
  return result;
}
