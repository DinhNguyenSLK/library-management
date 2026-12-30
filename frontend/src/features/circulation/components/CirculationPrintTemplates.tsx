import { PrintSheet } from "@/components/print/PrintSheet";
import { UI_STRINGS } from "@/constants/ui-strings";
import type {
  BorrowSlipResponse,
  FineReceiptResponse,
  LossRecordResponse,
  ReturnSlipResponse,
} from "@/features/circulation/api/circulation-api";
import {
  formatCompensationRatePercent,
  formatCurrencyVND,
  formatDateVN,
  formatIntegerVN,
} from "@/lib/formatters";

/**
 * Browser print template for Form BM6 — Book Borrow Slip ("Phiếu Mượn Sách", MH13, Tables 2.9–2.10).
 */
export function BorrowSlipPrintBM6({ slip }: { slip: BorrowSlipResponse | null }) {
  if (!slip) {
    return null;
  }
  const c = UI_STRINGS.circulation;
  const b = UI_STRINGS.books;
  const r = UI_STRINGS.readers;

  return (
    <PrintSheet
      formCode="BM6"
      title={c.bm6PrintTitle}
      subtitle={`${c.borrowSlipIdLabel}: ${slip.borrow_slip_id} — ${r.readerIdLabel}: ${slip.reader_id}`}
      leftSignatureLabel={UI_STRINGS.common.printReaderSignatureLabel}
      rightSignatureLabel={UI_STRINGS.common.printLibrarianSignatureLabel}
    >
      <table className="mb-4 w-full border-collapse border border-black text-sm">
        <tbody>
          <tr>
            <td className="w-1/2 border border-black px-3 py-2">
              <span className="font-semibold">{r.readerFullNameLabel}: </span>
              <span>{slip.full_name}</span>
            </td>
            <td className="w-1/4 border border-black px-3 py-2">
              <span className="font-semibold">{c.borrowDateLabel}: </span>
              <span className="tabular-nums">{formatDateVN(slip.borrow_date)}</span>
            </td>
            <td className="w-1/4 border border-black px-3 py-2">
              <span className="font-semibold">{c.dueDateLabel}: </span>
              <span className="tabular-nums font-semibold">
                {formatDateVN(slip.due_date)}
              </span>
            </td>
          </tr>
        </tbody>
      </table>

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
          </tr>
        </thead>
        <tbody>
          {slip.items.map((item, idx) => (
            <tr key={item.copy_id}>
              <td className="border border-black px-2 py-1.5 text-center tabular-nums">
                {idx + 1}
              </td>
              <td className="border border-black px-2 py-1.5 font-mono tabular-nums">
                {item.copy_id}
              </td>
              <td className="border border-black px-2 py-1.5">{item.title}</td>
              <td className="border border-black px-2 py-1.5">{item.genre_name}</td>
              <td className="border border-black px-2 py-1.5">
                {item.authors.join(", ")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-right text-xs font-semibold tabular-nums">
        {c.bm6TotalBooksLabel}: {formatIntegerVN(slip.items.length)}
      </p>
    </PrintSheet>
  );
}

/**
 * Browser print template for Form BM7 — Book Return Slip ("Phiếu Trả Sách", MH14, Table 2.11).
 * Lists ONLY the books actually returned on this slip.
 */
export function ReturnSlipPrintBM7({ slip }: { slip: ReturnSlipResponse | null }) {
  if (!slip) {
    return null;
  }
  const c = UI_STRINGS.circulation;
  const b = UI_STRINGS.books;
  const r = UI_STRINGS.readers;

  return (
    <PrintSheet
      formCode="BM7"
      title={c.bm7PrintTitle}
      subtitle={`${c.returnSlipIdLabel}: ${slip.return_slip_id} — ${r.readerIdLabel}: ${slip.reader_id}`}
      leftSignatureLabel={UI_STRINGS.common.printReaderSignatureLabel}
      rightSignatureLabel={UI_STRINGS.common.printLibrarianSignatureLabel}
    >
      <table className="mb-4 w-full border-collapse border border-black text-sm">
        <tbody>
          <tr>
            <td className="w-1/2 border border-black px-3 py-2">
              <span className="font-semibold">{r.readerFullNameLabel}: </span>
              <span>{slip.full_name}</span>
            </td>
            <td className="w-1/2 border border-black px-3 py-2">
              <span className="font-semibold">{c.returnDateLabel}: </span>
              <span className="tabular-nums">{formatDateVN(slip.return_date)}</span>
            </td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-2">
              <span className="font-semibold">{c.periodFineLabel}: </span>
              <span className="tabular-nums font-semibold">
                {formatCurrencyVND(slip.period_fine_total)}
              </span>
            </td>
            <td className="border border-black px-3 py-2">
              <span className="font-semibold">{c.bm7TotalDebtLabel}: </span>
              <span className="tabular-nums font-semibold">
                {formatCurrencyVND(slip.new_total_debt)}
              </span>
            </td>
          </tr>
        </tbody>
      </table>

      <table className="w-full border-collapse border border-black text-xs">
        <thead>
          <tr>
            <th className="w-10 border border-black px-2 py-1.5 text-center font-semibold">
              {UI_STRINGS.common.stt}
            </th>
            <th className="w-24 border border-black px-2 py-1.5 text-left font-semibold">
              {b.colCopyId}
            </th>
            <th className="w-24 border border-black px-2 py-1.5 text-center font-semibold">
              {c.colBorrowDate}
            </th>
            <th className="w-24 border border-black px-2 py-1.5 text-right font-semibold">
              {c.colBorrowDays}
            </th>
            <th className="w-28 border border-black px-2 py-1.5 text-left font-semibold">
              {c.colReturnCondition}
            </th>
            <th className="w-28 border border-black px-2 py-1.5 text-right font-semibold">
              {c.colLateFine}
            </th>
            <th className="w-32 border border-black px-2 py-1.5 text-right font-semibold">
              {c.colCompensation}
            </th>
          </tr>
        </thead>
        <tbody>
          {slip.items.map((item, idx) => (
            <tr key={item.copy_id}>
              <td className="border border-black px-2 py-1.5 text-center tabular-nums">
                {idx + 1}
              </td>
              <td className="border border-black px-2 py-1.5 font-mono tabular-nums">
                {item.copy_id}
              </td>
              <td className="border border-black px-2 py-1.5 text-center tabular-nums">
                {formatDateVN(item.borrow_date)}
              </td>
              <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                {formatIntegerVN(item.borrow_days)}
              </td>
              <td className="border border-black px-2 py-1.5">{item.return_condition}</td>
              <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                {formatCurrencyVND(item.late_fine)}
              </td>
              <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                {formatCurrencyVND(item.compensation_amount)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </PrintSheet>
  );
}

/**
 * Browser print template for Form BM9 — Lost/Damaged Book Record ("Phiếu Ghi Nhận Sách Mất, Hư Hỏng",
 * MH15, Table 2.13) with `MaPhieuXuLy` and exact 9 report fields.
 */
export function LossRecordPrintBM9({ record }: { record: LossRecordResponse | null }) {
  if (!record) {
    return null;
  }
  const c = UI_STRINGS.circulation;
  const b = UI_STRINGS.books;
  const r = UI_STRINGS.readers;

  return (
    <PrintSheet
      formCode="BM9"
      title={c.bm9PrintTitle}
      subtitle={`${c.lossRecordIdLabel}: ${record.loss_record_id}`}
      leftSignatureLabel={UI_STRINGS.common.printReaderSignatureLabel}
      rightSignatureLabel={UI_STRINGS.common.printLibrarianSignatureLabel}
    >
      <table className="w-full border-collapse border border-black text-sm">
        <tbody>
          <tr>
            <td className="w-1/3 border border-black px-3 py-2">
              <span className="font-semibold">{b.copyIdLabel}: </span>
              <span className="font-mono tabular-nums">{record.copy_id}</span>
            </td>
            <td className="w-1/3 border border-black px-3 py-2">
              <span className="font-semibold">{b.colBookTitle}: </span>
              <span>{record.title}</span>
            </td>
            <td className="w-1/3 border border-black px-3 py-2">
              <span className="font-semibold">{c.returnDateLabel}: </span>
              <span className="tabular-nums">{formatDateVN(record.return_date)}</span>
            </td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-2">
              <span className="font-semibold">{c.lossBookConditionLabel}: </span>
              <span>
                {record.applied_damage_rate !== null &&
                record.applied_damage_rate !== undefined
                  ? c.conditionWithDamageRate(
                      record.book_condition,
                      record.applied_damage_rate
                    )
                  : record.book_condition}
              </span>
            </td>
            <td className="border border-black px-3 py-2">
              <span className="font-semibold">{r.readerFullNameLabel}: </span>
              <span>{record.reader_full_name}</span>
            </td>
            <td className="border border-black px-3 py-2">
              <span className="font-semibold">{c.lossBookPriceLabel}: </span>
              <span className="tabular-nums">
                {formatCurrencyVND(record.applied_price)}
              </span>
            </td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-2">
              <span className="font-semibold">{c.lossCompRateLabel}: </span>
              <span className="tabular-nums">
                {formatCompensationRatePercent(record.applied_comp_rate)}
              </span>
            </td>
            <td className="border border-black px-3 py-2">
              <span className="font-semibold">{c.lossCompAmountLabel}: </span>
              <span className="tabular-nums font-semibold">
                {formatCurrencyVND(record.compensation_amount)}
              </span>
            </td>
            <td className="border border-black px-3 py-2">
              <span className="font-semibold">{c.lossNewDebtLabel}: </span>
              <span className="tabular-nums font-semibold">
                {formatCurrencyVND(record.new_total_debt)}
              </span>
            </td>
          </tr>
        </tbody>
      </table>
    </PrintSheet>
  );
}

/**
 * Browser print template for Form BM8 — Fine Collection Receipt ("Phiếu Thu Tiền Phạt", MH16, Table 2.12).
 */
export function FineReceiptPrintBM8({ receipt }: { receipt: FineReceiptResponse | null }) {
  if (!receipt) {
    return null;
  }
  const c = UI_STRINGS.circulation;
  const r = UI_STRINGS.readers;

  return (
    <PrintSheet
      formCode="BM8"
      title={c.bm8PrintTitle}
      subtitle={`${c.fineSlipIdLabel}: ${receipt.fine_receipt_id} — ${c.fineDateLabel}: ${formatDateVN(receipt.collection_date)}`}
      leftSignatureLabel={UI_STRINGS.common.printReaderSignatureLabel}
      rightSignatureLabel={UI_STRINGS.common.printLibrarianSignatureLabel}
    >
      <table className="w-full border-collapse border border-black text-sm">
        <tbody>
          <tr>
            <td className="w-1/3 border border-black px-3 py-2 font-semibold">
              {r.readerFullNameLabel}
            </td>
            <td className="border border-black px-3 py-2">
              {receipt.full_name} ({r.readerIdLabel}: {receipt.reader_id})
            </td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-2 font-semibold">
              {c.fineDebtBeforeLabel}
            </td>
            <td className="border border-black px-3 py-2 tabular-nums">
              {formatCurrencyVND(receipt.debt_before)}
            </td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-2 font-semibold">
              {c.fineAmountPrintLabel}
            </td>
            <td className="border border-black px-3 py-2 tabular-nums font-semibold">
              {formatCurrencyVND(receipt.amount_collected)}
            </td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-2 font-semibold">
              {c.fineRemainingLabel}
            </td>
            <td className="border border-black px-3 py-2 tabular-nums font-semibold">
              {formatCurrencyVND(receipt.remaining_debt)}
            </td>
          </tr>
        </tbody>
      </table>
    </PrintSheet>
  );
}
