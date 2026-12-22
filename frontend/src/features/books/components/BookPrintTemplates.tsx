import { PrintSheet } from "@/components/print/PrintSheet";
import { UI_STRINGS } from "@/constants/ui-strings";
import type {
  BookCopySummary,
  BookReceiptRecord,
} from "@/features/books/api/books-api";
import {
  formatCurrencyVND,
  formatDateVN,
  formatIntegerVN,
} from "@/lib/formatters";

/**
 * Browser print template for Form BM5 — Book List ("Danh Sách Sách", MH09, Table 2.8).
 * Strictly renders the 6 BM5 columns and omits the `"Thao tác"` column.
 */
export function BookListPrintBM5({ copies }: { copies: readonly BookCopySummary[] }) {
  const b = UI_STRINGS.books;

  return (
    <PrintSheet
      formCode="BM5"
      title={b.bm5PrintTitle}
      subtitle={b.searchCountSummary(formatIntegerVN(copies.length))}
    >
      <table className="w-full border-collapse border border-black text-xs">
        <thead>
          <tr>
            <th className="w-12 border border-black px-2 py-1.5 text-center font-semibold">
              {UI_STRINGS.common.stt}
            </th>
            <th className="w-28 border border-black px-2 py-1.5 text-left font-semibold">
              {b.colCopyId}
            </th>
            <th className="border border-black px-2 py-1.5 text-left font-semibold">
              {b.colBookTitle}
            </th>
            <th className="w-28 border border-black px-2 py-1.5 text-left font-semibold">
              {b.colGenre}
            </th>
            <th className="w-44 border border-black px-2 py-1.5 text-left font-semibold">
              {b.colAuthors}
            </th>
            <th className="w-32 border border-black px-2 py-1.5 text-left font-semibold">
              {b.colStatus}
            </th>
          </tr>
        </thead>
        <tbody>
          {copies.map((copy, idx) => (
            <tr key={copy.copy_id}>
              <td className="border border-black px-2 py-1.5 text-center tabular-nums">
                {idx + 1}
              </td>
              <td className="border border-black px-2 py-1.5 font-mono tabular-nums">
                {copy.copy_id}
              </td>
              <td className="border border-black px-2 py-1.5">{copy.title}</td>
              <td className="border border-black px-2 py-1.5">{copy.genre_name}</td>
              <td className="border border-black px-2 py-1.5">
                {copy.authors.join(", ")}
              </td>
              <td className="border border-black px-2 py-1.5">{copy.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </PrintSheet>
  );
}

/**
 * Browser print template for Form BM4 — Book Intake Receipt ("Phiếu Nhập Sách", MH12, Table 2.6).
 * Includes `MaPhieuNhap`, `NgayNhap`, and per-line BM4 details with `MaSach` and `MaCuonSach` list.
 */
export function BookReceiptPrintBM4({
  receipt,
}: {
  receipt: BookReceiptRecord | null;
}) {
  if (!receipt) {
    return null;
  }
  const b = UI_STRINGS.books;

  return (
    <PrintSheet
      formCode="BM4"
      title={b.bm4PrintTitle}
      subtitle={`${b.receiptIdLabel}: ${receipt.receipt_id} — ${b.receiptDateLabel}: ${formatDateVN(receipt.receipt_date)}`}
    >
      <table className="w-full border-collapse border border-black text-xs">
        <thead>
          <tr>
            <th className="w-10 border border-black px-2 py-1.5 text-center font-semibold">
              {UI_STRINGS.common.stt}
            </th>
            <th className="border border-black px-2 py-1.5 text-left font-semibold">
              {b.colBookTitle}
            </th>
            <th className="w-20 border border-black px-2 py-1.5 text-left font-semibold">
              {b.colGenre}
            </th>
            <th className="w-32 border border-black px-2 py-1.5 text-left font-semibold">
              {b.colAuthors}
            </th>
            <th className="w-28 border border-black px-2 py-1.5 text-left font-semibold">
              {b.colPublisher}
            </th>
            <th className="w-16 border border-black px-2 py-1.5 text-center font-semibold">
              {b.colPublishYear}
            </th>
            <th className="w-24 border border-black px-2 py-1.5 text-right font-semibold">
              {b.colPrice}
            </th>
            <th className="w-16 border border-black px-2 py-1.5 text-right font-semibold">
              {b.colQuantity}
            </th>
            <th className="w-16 border border-black px-2 py-1.5 text-center font-semibold">
              {b.bm4ColEditionId}
            </th>
            <th className="w-32 border border-black px-2 py-1.5 text-left font-semibold">
              {b.bm4ColCopyIds}
            </th>
          </tr>
        </thead>
        <tbody>
          {receipt.items.map((item, idx) => (
            <tr key={`${item.edition_id}-${idx}`}>
              <td className="border border-black px-2 py-1.5 text-center tabular-nums">
                {idx + 1}
              </td>
              <td className="border border-black px-2 py-1.5">{item.title}</td>
              <td className="border border-black px-2 py-1.5">{item.genre_name}</td>
              <td className="border border-black px-2 py-1.5">
                {item.authors.join(", ")}
              </td>
              <td className="border border-black px-2 py-1.5">{item.publisher}</td>
              <td className="border border-black px-2 py-1.5 text-center tabular-nums">
                {item.publish_year}
              </td>
              <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                {formatCurrencyVND(item.price)}
              </td>
              <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                {formatIntegerVN(item.quantity)}
              </td>
              <td className="border border-black px-2 py-1.5 text-center font-mono tabular-nums">
                {item.edition_id}
              </td>
              <td className="border border-black px-2 py-1.5 font-mono tabular-nums">
                {item.copy_ids.join(", ")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-4 text-right text-xs font-semibold tabular-nums">
        {b.bm4TotalCopiesLabel}: {formatIntegerVN(receipt.total_copies_created)}
      </p>
    </PrintSheet>
  );
}
