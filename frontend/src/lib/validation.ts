/**
 * Shared client-side preliminary validation helpers mirroring backend domain rules.
 */

export const MAX_PG_INT32 = 2_147_483_647;
export const MAX_BOOK_PRICE = 999_999_999_999;
export const MAX_DAILY_FINE_RATE = 9_999_999_999;
export const MAX_COMPENSATION_RATE = 999.99;
export const MAX_PASSWORD_LENGTH = 128;

export const READER_ID_PREFIXES = ["DG"] as const;
export const BOOK_COPY_ID_PREFIXES = ["CS", "MS"] as const;

const POSITIVE_INT_REGEX = /^\d+$/;
const NON_NEGATIVE_INT_REGEX = /^\d+$/;
const DECIMAL_UP_TO_2_REGEX = /^\d+(?:\.\d{1,2})?$/;
const FORBIDDEN_USERNAME_REGEX = /[\s/?#%\\]/;

/** Normalize arbitrary text to Unicode NFC form without modifying whitespace. */
export function normalizeNfc(raw: string): string {
  return raw.normalize("NFC");
}

/** Normalize text to Unicode NFC form and trim outer whitespace. */
export function normalizeTrimmedText(raw: string): string {
  return raw.normalize("NFC").trim();
}

/** Parse a positive 32-bit PostgreSQL INTEGER from a URL param or text field. */
export function parsePositiveIntId(raw: string | undefined): number | null {
  if (!raw) {
    return null;
  }
  const trimmed = normalizeTrimmedText(raw);
  if (!POSITIVE_INT_REGEX.test(trimmed)) {
    return null;
  }
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < 1 || num > MAX_PG_INT32) {
    return null;
  }
  return num;
}

/**
 * Parse a positive 32-bit PostgreSQL INTEGER with an optional case-insensitive prefix
 * (e.g., `"76"`, `"076"`, `"DG076"`, `"dg0076"`, `"CS076"`, `"MS076"`).
 */
export function parsePrefixedPositiveIntId(
  raw: string | undefined,
  allowedPrefixes: readonly string[]
): number | null {
  if (!raw) {
    return null;
  }
  const trimmed = normalizeTrimmedText(raw);
  if (!trimmed) {
    return null;
  }

  let digitsPart: string | null = null;
  if (POSITIVE_INT_REGEX.test(trimmed)) {
    digitsPart = trimmed;
  } else {
    const upper = trimmed.toUpperCase();
    for (const prefix of allowedPrefixes) {
      const upperPrefix = prefix.normalize("NFC").toUpperCase();
      if (upper.startsWith(upperPrefix)) {
        const remainder = upper.slice(upperPrefix.length);
        if (POSITIVE_INT_REGEX.test(remainder)) {
          digitsPart = remainder;
          break;
        }
      }
    }
  }

  if (!digitsPart) {
    return null;
  }
  const num = Number(digitsPart);
  if (!Number.isSafeInteger(num) || num < 1 || num > MAX_PG_INT32) {
    return null;
  }
  return num;
}

/** Normalize reader lookup queries (NFC + trim) and unwrap optional `"DG"` ID prefixes. */
export function normalizeReaderLookupQuery(raw: string): string {
  const trimmed = normalizeTrimmedText(raw);
  const parsedId = parsePrefixedPositiveIntId(trimmed, READER_ID_PREFIXES);
  return parsedId !== null ? String(parsedId) : trimmed;
}

/** Parse a strict non-negative integer string (no decimals, no letters, no sign). */
export function parseStrictNonNegativeInt(raw: string): number | null {
  const trimmed = normalizeTrimmedText(raw);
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
  const normalized = normalizeTrimmedText(raw).replace(",", ".");
  if (!normalized || !DECIMAL_UP_TO_2_REGEX.test(normalized)) {
    return null;
  }
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0 || num > MAX_COMPENSATION_RATE) {
    return null;
  }
  return Math.round(num * 100) / 100;
}

/** Validate raw untrimmed password per "QĐ12": length 6..128 and not solely whitespace. */
export function isValidNewPassword(password: string): boolean {
  return (
    password.length >= 6 &&
    password.length <= MAX_PASSWORD_LENGTH &&
    password.trim() !== ""
  );
}

/** Validate new username per MH30: 1..50 NFC chars, not `"."`/`".."`, no whitespace or `/`, `\`, `?`, `#`, `%`. */
export function isValidNewUsername(username: string): boolean {
  const normalized = normalizeNfc(username);
  return (
    normalized.length >= 1 &&
    normalized.length <= 50 &&
    normalized !== "." &&
    normalized !== ".." &&
    !FORBIDDEN_USERNAME_REGEX.test(normalized)
  );
}

const EMAIL_BASIC_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Validate email syntax & `VARCHAR(100)` bound for MH05/MH06 ("QĐ1"). */
export function isValidEmail(raw: string): boolean {
  const trimmed = normalizeTrimmedText(raw);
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

/** Normalize to NFC, trim outer whitespace, and collapse internal runs to a single space (`TenDauSach`, `NhaXuatBan`). */
export function normalizeCollapsedWhitespace(raw: string): string {
  return raw.normalize("NFC").trim().replace(/\s+/g, " ");
}

/** Parse a positive VND integer (`1..999_999_999_999`), allowing optional Vietnamese dot grouping. */
export function parsePositiveVndInput(raw: string): number | null {
  const trimmed = normalizeTrimmedText(raw);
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
