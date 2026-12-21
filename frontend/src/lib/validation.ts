/**
 * Shared client-side preliminary validation helpers mirroring backend domain rules.
 */

export const MAX_PG_INT32 = 2_147_483_647;
export const MAX_BOOK_PRICE = 999_999_999_999;
export const MAX_DAILY_FINE_RATE = 9_999_999_999;
export const MAX_COMPENSATION_RATE = 999.99;

const POSITIVE_INT_REGEX = /^\d+$/;
const NON_NEGATIVE_INT_REGEX = /^\d+$/;
const DECIMAL_UP_TO_2_REGEX = /^\d+(?:\.\d{1,2})?$/;
const FORBIDDEN_USERNAME_REGEX = /[\s/?#%]/;

/** Parse a positive 32-bit PostgreSQL INTEGER from a URL param or text field. */
export function parsePositiveIntId(raw: string | undefined): number | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (!POSITIVE_INT_REGEX.test(trimmed)) {
    return null;
  }
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < 1 || num > MAX_PG_INT32) {
    return null;
  }
  return num;
}

/** Parse a strict non-negative integer string (no decimals, no letters, no sign). */
export function parseStrictNonNegativeInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || !NON_NEGATIVE_INT_REGEX.test(trimmed)) {
    return null;
  }
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < 0) {
    return null;
  }
  return num;
}

/**
 * Parse `TiLeBoiThuong` within `[0, 999.99]` with at most 2 decimal places.
 * Accepts either dot (`.`) or comma (`,`) decimal separator for Vietnamese keyboard ergonomics.
 */
export function parseCompensationRateInput(raw: string): number | null {
  const normalized = raw.trim().replace(",", ".");
  if (!normalized || !DECIMAL_UP_TO_2_REGEX.test(normalized)) {
    return null;
  }
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0 || num > MAX_COMPENSATION_RATE) {
    return null;
  }
  return Math.round(num * 100) / 100;
}

/** Validate raw untrimmed password per "QĐ12": length >= 6 and not solely whitespace. */
export function isValidNewPassword(password: string): boolean {
  return password.length >= 6 && password.trim() !== "";
}

/** Validate new username per MH30: 1..50 chars, no whitespace, no `/`, `?`, `#`, `%`. */
export function isValidNewUsername(username: string): boolean {
  return (
    username.length >= 1 &&
    username.length <= 50 &&
    !FORBIDDEN_USERNAME_REGEX.test(username)
  );
}

const EMAIL_BASIC_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Validate email syntax & `VARCHAR(100)` bound for MH05/MH06 ("QĐ1"). */
export function isValidEmail(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 100 || !EMAIL_BASIC_REGEX.test(trimmed)) {
    return false;
  }
  const [localPart, domainPart] = trimmed.split("@");
  if (!localPart || !domainPart) {
    return false;
  }
  if (
    localPart.startsWith(".") ||
    localPart.endsWith(".") ||
    localPart.includes("..") ||
    domainPart.startsWith(".") ||
    domainPart.endsWith(".") ||
    domainPart.includes("..")
  ) {
    return false;
  }
  return true;
}

/** Trim outer whitespace and collapse internal runs to a single space (`TenDauSach`, `NhaXuatBan`). */
export function normalizeCollapsedWhitespace(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

/** Parse a positive VND integer (`1..999_999_999_999`), allowing optional Vietnamese dot grouping. */
export function parsePositiveVndInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  // Allow either plain digits (`30000`) or strict dot-grouped thousands (`30.000`).
  const isPlainDigits = /^\d+$/.test(trimmed);
  const isDotGrouped = /^\d{1,3}(?:\.\d{3})+$/.test(trimmed);
  if (!isPlainDigits && !isDotGrouped) {
    return null;
  }
  const digitsOnly = trimmed.replace(/\./g, "");
  const num = Number(digitsOnly);
  if (!Number.isSafeInteger(num) || num < 1 || num > MAX_BOOK_PRICE) {
    return null;
  }
  return num;
}
