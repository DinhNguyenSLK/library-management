import { describe, expect, it } from "vitest";
import {
  BOOK_COPY_ID_PREFIXES,
  formatDateDigitsInput,
  hasVietnameseAccents,
  isValidEmail,
  isValidNewPassword,
  isValidNewUsername,
  matchesVietnameseSearch,
  MAX_PASSWORD_LENGTH,
  MAX_PG_INT32,
  normalizeCollapsedWhitespace,
  normalizeNfc,
  normalizeReaderLookupQuery,
  normalizeTrimmedText,
  parseCompensationRateInput,
  parsePositiveIntId,
  parsePositiveVndInput,
  parsePrefixedPositiveIntId,
  parseStrictNonNegativeInt,
  READER_ID_PREFIXES,
  stripVietnameseAccents,
} from "@/lib/validation";

describe("validation helpers", () => {
  describe("H1 Unicode NFC and whitespace normalization", () => {
    const nfdAuthor = "Nguye\u0302\u0303n Nha\u0323\u0302t A\u0301nh";
    const nfcAuthor = "Nguyễn Nhật Ánh";

    it("normalizeNfc converts NFD Vietnamese text to NFC without altering whitespace", () => {
      expect(nfdAuthor).not.toBe(nfcAuthor);
      expect(normalizeNfc(nfdAuthor)).toBe(nfcAuthor);
      expect(normalizeNfc(`  ${nfdAuthor}  `)).toBe(`  ${nfcAuthor}  `);
    });

    it("normalizeTrimmedText normalizes to NFC and trims outer whitespace", () => {
      expect(normalizeTrimmedText(` \t\n ${nfdAuthor} \r\n `)).toBe(nfcAuthor);
    });

    it("normalizeCollapsedWhitespace normalizes to NFC and collapses tabs, newlines, and multiple spaces", () => {
      const messy = ` \t Nguye\u0302\u0303n   \t\n Nha\u0323\u0302t \r\n   A\u0301nh \t `;
      expect(normalizeCollapsedWhitespace(messy)).toBe(nfcAuthor);
      expect(normalizeCollapsedWhitespace("   ")).toBe("");
    });
  });

  describe("M6 positive and prefixed ID parsing", () => {
    it("parsePositiveIntId accepts 1..MAX_PG_INT32 and rejects out-of-range or malformed values", () => {
      expect(parsePositiveIntId("1")).toBe(1);
      expect(parsePositiveIntId(" 076 ")).toBe(76);
      expect(parsePositiveIntId(String(MAX_PG_INT32))).toBe(MAX_PG_INT32);

      expect(parsePositiveIntId(undefined)).toBeNull();
      expect(parsePositiveIntId("")).toBeNull();
      expect(parsePositiveIntId("0")).toBeNull();
      expect(parsePositiveIntId("-1")).toBeNull();
      expect(parsePositiveIntId("2147483648")).toBeNull();
      expect(parsePositiveIntId("12a")).toBeNull();
      expect(parsePositiveIntId("1.5")).toBeNull();
    });

    it("parsePrefixedPositiveIntId parses reader IDs with optional DG prefix", () => {
      expect(parsePrefixedPositiveIntId("76", READER_ID_PREFIXES)).toBe(76);
      expect(parsePrefixedPositiveIntId("076", READER_ID_PREFIXES)).toBe(76);
      expect(parsePrefixedPositiveIntId("DG076", READER_ID_PREFIXES)).toBe(76);
      expect(parsePrefixedPositiveIntId("dg001", READER_ID_PREFIXES)).toBe(1);
      expect(parsePrefixedPositiveIntId("  dG0042  ", READER_ID_PREFIXES)).toBe(42);
      expect(
        parsePrefixedPositiveIntId(`DG${MAX_PG_INT32}`, READER_ID_PREFIXES)
      ).toBe(MAX_PG_INT32);

      expect(parsePrefixedPositiveIntId("DG0", READER_ID_PREFIXES)).toBeNull();
      expect(parsePrefixedPositiveIntId("DG-1", READER_ID_PREFIXES)).toBeNull();
      expect(parsePrefixedPositiveIntId("CS076", READER_ID_PREFIXES)).toBeNull();
      expect(parsePrefixedPositiveIntId("DG2147483648", READER_ID_PREFIXES)).toBeNull();
      expect(parsePrefixedPositiveIntId("DG12a", READER_ID_PREFIXES)).toBeNull();
      expect(parsePrefixedPositiveIntId("DG", READER_ID_PREFIXES)).toBeNull();
      expect(parsePrefixedPositiveIntId("", READER_ID_PREFIXES)).toBeNull();
      expect(parsePrefixedPositiveIntId(undefined, READER_ID_PREFIXES)).toBeNull();
    });

    it("parsePrefixedPositiveIntId parses book copy IDs with optional CS/MS prefix", () => {
      expect(parsePrefixedPositiveIntId("76", BOOK_COPY_ID_PREFIXES)).toBe(76);
      expect(parsePrefixedPositiveIntId("CS076", BOOK_COPY_ID_PREFIXES)).toBe(76);
      expect(parsePrefixedPositiveIntId("cs0076", BOOK_COPY_ID_PREFIXES)).toBe(76);
      expect(parsePrefixedPositiveIntId("MS076", BOOK_COPY_ID_PREFIXES)).toBe(76);
      expect(parsePrefixedPositiveIntId("ms1", BOOK_COPY_ID_PREFIXES)).toBe(1);

      expect(parsePrefixedPositiveIntId("DG076", BOOK_COPY_ID_PREFIXES)).toBeNull();
      expect(parsePrefixedPositiveIntId("MS0", BOOK_COPY_ID_PREFIXES)).toBeNull();
      expect(parsePrefixedPositiveIntId("CS0", BOOK_COPY_ID_PREFIXES)).toBeNull();
      expect(
        parsePrefixedPositiveIntId("CS2147483648", BOOK_COPY_ID_PREFIXES)
      ).toBeNull();
      expect(parsePrefixedPositiveIntId("MS-5", BOOK_COPY_ID_PREFIXES)).toBeNull();
      expect(parsePrefixedPositiveIntId("CS12x", BOOK_COPY_ID_PREFIXES)).toBeNull();
    });

    it("normalizeReaderLookupQuery unwraps DG-prefixed IDs and NFC-trims free-text names", () => {
      expect(normalizeReaderLookupQuery("DG076")).toBe("76");
      expect(normalizeReaderLookupQuery("  dg001  ")).toBe("1");
      expect(normalizeReaderLookupQuery("007")).toBe("7");
      expect(normalizeReaderLookupQuery("  Nguye\u0302\u0303n Va\u0306n A  ")).toBe(
        "Nguyễn Văn A"
      );
      expect(normalizeReaderLookupQuery("DG0")).toBe("DG0");
    });
  });

  describe("M2 username and M5 password validation", () => {
    it("isValidNewUsername rejects path traversal, forbidden URL chars, spaces, and >50 chars while keeping case sensitivity", () => {
      expect(isValidNewUsername("admin")).toBe(true);
      expect(isValidNewUsername("Admin_01")).toBe(true);
      expect(isValidNewUsername("thu.thu-1")).toBe(true);
      expect(isValidNewUsername("a".repeat(50))).toBe(true);

      expect(isValidNewUsername("")).toBe(false);
      expect(isValidNewUsername(".")).toBe(false);
      expect(isValidNewUsername("..")).toBe(false);
      expect(isValidNewUsername("a\\b")).toBe(false);
      expect(isValidNewUsername("a/b")).toBe(false);
      expect(isValidNewUsername("a?b")).toBe(false);
      expect(isValidNewUsername("a#b")).toBe(false);
      expect(isValidNewUsername("a%b")).toBe(false);
      expect(isValidNewUsername("user name")).toBe(false);
      expect(isValidNewUsername("user\tname")).toBe(false);
      expect(isValidNewUsername("a".repeat(51))).toBe(false);
    });

    it("isValidNewPassword enforces 6..128 chars, rejects whitespace-only, and preserves untrimmed padded passwords", () => {
      expect(isValidNewPassword("12345")).toBe(false);
      expect(isValidNewPassword("123456")).toBe(true);
      expect(isValidNewPassword("  ab  ")).toBe(true);
      expect(isValidNewPassword(" 12345")).toBe(true);
      expect(isValidNewPassword("a".repeat(MAX_PASSWORD_LENGTH))).toBe(true);

      expect(isValidNewPassword("      ")).toBe(false);
      expect(isValidNewPassword("\t\n   \r")).toBe(false);
      expect(isValidNewPassword("a".repeat(MAX_PASSWORD_LENGTH + 1))).toBe(false);
    });
  });

  describe("numeric, currency, rate, and email validation", () => {
    it("parseStrictNonNegativeInt parses non-negative integers only", () => {
      expect(parseStrictNonNegativeInt("0")).toBe(0);
      expect(parseStrictNonNegativeInt("  42  ")).toBe(42);
      expect(parseStrictNonNegativeInt("-1")).toBeNull();
      expect(parseStrictNonNegativeInt("1.5")).toBeNull();
      expect(parseStrictNonNegativeInt("")).toBeNull();
    });

    it("parsePositiveVndInput parses plain and Vietnamese dot-grouped positive VND amounts", () => {
      expect(parsePositiveVndInput("1")).toBe(1);
      expect(parsePositiveVndInput("30000")).toBe(30000);
      expect(parsePositiveVndInput("30.000")).toBe(30000);
      expect(parsePositiveVndInput("999.999.999.999")).toBe(999_999_999_999);

      expect(parsePositiveVndInput("")).toBeNull();
      expect(parsePositiveVndInput("0")).toBeNull();
      expect(parsePositiveVndInput("-5000")).toBeNull();
      expect(parsePositiveVndInput("30.5")).toBeNull();
      expect(parsePositiveVndInput("30,5")).toBeNull();
      expect(parsePositiveVndInput("1.000.000.000.000")).toBeNull();
      expect(parsePositiveVndInput("1000.000")).toBeNull();
    });

    it("parseCompensationRateInput accepts dot/comma decimals up to 2 places within 0..999.99", () => {
      expect(parseCompensationRateInput("0")).toBe(0);
      expect(parseCompensationRateInput("1")).toBe(1);
      expect(parseCompensationRateInput("1.25")).toBe(1.25);
      expect(parseCompensationRateInput("1,5")).toBe(1.5);
      expect(parseCompensationRateInput("  999,99  ")).toBe(999.99);

      expect(parseCompensationRateInput("")).toBeNull();
      expect(parseCompensationRateInput("-0.5")).toBeNull();
      expect(parseCompensationRateInput("1.234")).toBeNull();
      expect(parseCompensationRateInput("1,234")).toBeNull();
      expect(parseCompensationRateInput("1000")).toBeNull();
      expect(parseCompensationRateInput("999.999")).toBeNull();
      expect(parseCompensationRateInput("abc")).toBeNull();
    });

    it("isValidEmail validates syntax, dot placement, and 100-char limit", () => {
      expect(isValidEmail("nmkhang@yahoo.com")).toBe(true);
      expect(isValidEmail("  user.name+1@sub.domain.vn  ")).toBe(true);

      expect(isValidEmail("")).toBe(false);
      expect(isValidEmail("bad-email")).toBe(false);
      expect(isValidEmail("a@b.c")).toBe(false);
      expect(isValidEmail(".user@example.com")).toBe(false);
      expect(isValidEmail("user.@example.com")).toBe(false);
      expect(isValidEmail("a..b@example.com")).toBe(false);
      expect(isValidEmail("user@.example.com")).toBe(false);
      expect(isValidEmail("user@example..com")).toBe(false);
      expect(isValidEmail(`${"a".repeat(90)}@example.com`)).toBe(false);
    });
  });

  describe("Chapter 7 UX helpers: smart Vietnamese search and date auto-formatting", () => {
    it("stripVietnameseAccents folds Vietnamese diacritics and đ/Đ while preserving case", () => {
      expect(stripVietnameseAccents("Nguyễn Nhật Ánh")).toBe("Nguyen Nhat Anh");
      expect(stripVietnameseAccents("Đỗ Thị Thanh Tuyền")).toBe("Do Thi Thanh Tuyen");
      expect(stripVietnameseAccents("Kỹ thuật lập trình")).toBe("Ky thuat lap trinh");
      expect(hasVietnameseAccents("nguyen")).toBe(false);
      expect(hasVietnameseAccents("nguyễn")).toBe(true);
      expect(hasVietnameseAccents("đọc")).toBe(true);
    });

    it("matchesVietnameseSearch supports mixed accented/unaccented per-token queries", () => {
      expect(matchesVietnameseSearch("Nguyễn Nhật Ánh", "Nguyen Nhật")).toBe(true);
      expect(matchesVietnameseSearch("Nguyễn Nhật Ánh", "Nguyen Nhạt")).toBe(false);
      expect(matchesVietnameseSearch("Nguyễn Minh Khang", "nguyen khang")).toBe(true);
      expect(matchesVietnameseSearch("Nguyễn Minh Khang", "nguyen minh")).toBe(true);
      expect(matchesVietnameseSearch("Đắc Nhân Tâm", "dac nhan")).toBe(true);
      expect(matchesVietnameseSearch("Đắc Nhân Tâm", "Đắc Tâm")).toBe(true);
      expect(matchesVietnameseSearch("Đắc Nhân Tâm", "Đức Tâm")).toBe(false);
      expect(matchesVietnameseSearch("Kỹ thuật lập trình", "")).toBe(true);
    });

    it("formatDateDigitsInput inserts slashes cleanly while typing and respects backspace", () => {
      expect(formatDateDigitsInput("29122026", "")).toBe("29/12/2026");
      expect(formatDateDigitsInput("0503", "050")).toBe("05/03");
      expect(formatDateDigitsInput("29/122026", "29/12")).toBe("29/12/2026");
      expect(formatDateDigitsInput("29/1", "29/12")).toBe("29/1");
      expect(formatDateDigitsInput("29/", "29/1")).toBe("29/");
      expect(formatDateDigitsInput("", "2")).toBe("");
    });
  });
});
