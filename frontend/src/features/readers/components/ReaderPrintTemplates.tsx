import { PrintSheet } from "@/components/print/PrintSheet";
import { UI_STRINGS } from "@/constants/ui-strings";
import type {
  ReaderRecord,
  ReaderSummary,
  RenewalSlipResponse,
} from "@/features/readers/api/readers-api";
import { formatCurrencyVND, formatDateVN, formatIntegerVN } from "@/lib/formatters";

/**
 * Browser print template for Form BM1 — Reader Card ("Thẻ Độc Giả", MH05, Tables 2.2–2.3).
 */
export function ReaderCardPrintBM1({ reader }: { reader: ReaderRecord | null }) {
  if (!reader) {
    return null;
  }
  const r = UI_STRINGS.readers;

  return (
    <PrintSheet formCode="BM1" title={r.bm1PrintTitle}>
      <table className="w-full border-collapse border border-black text-sm">
        <tbody>
          <tr>
            <td className="border border-black px-3 py-2">
              <span className="font-semibold">{r.readerIdLabel}: </span>
              <span className="tabular-nums font-mono">{reader.id}</span>
            </td>
            <td className="border border-black px-3 py-2">
              <span className="font-semibold">{r.readerTypeLabel}: </span>
              <span>{reader.reader_type_name}</span>
            </td>
            <td className="border border-black px-3 py-2">
              <span className="font-semibold">{r.birthDateLabel}: </span>
              <span className="tabular-nums">{formatDateVN(reader.birth_date)}</span>
            </td>
          </tr>
          <tr>
            <td colSpan={3} className="border border-black px-3 py-2">
              <span className="font-semibold">{r.fullNameLabel}: </span>
              <span>{reader.full_name}</span>
            </td>
          </tr>
          <tr>
            <td colSpan={2} className="border border-black px-3 py-2">
              <span className="font-semibold">{r.addressLabel}: </span>
              <span>{reader.address}</span>
            </td>
            <td className="border border-black px-3 py-2">
              <span className="font-semibold">{r.emailLabel}: </span>
              <span>{reader.email}</span>
            </td>
          </tr>
          <tr>
            <td colSpan={2} className="border border-black px-3 py-2">
              <span className="font-semibold">{r.cardCreatedDateLabel}: </span>
              <span className="tabular-nums">{formatDateVN(reader.card_created_date)}</span>
            </td>
            <td className="border border-black px-3 py-2">
              <span className="font-semibold">{r.cardExpiryDateLabel}: </span>
              <span className="tabular-nums font-semibold">
                {formatDateVN(reader.card_expiry_date)}
              </span>
            </td>
          </tr>
        </tbody>
      </table>
    </PrintSheet>
  );
}

/**
 * Browser print template for Form BM2 — Reader Card Renewal Slip ("Phiếu Gia Hạn Thẻ Độc Giả", MH08).
 */
export function RenewalSlipPrintBM2({ slip }: { slip: RenewalSlipResponse | null }) {
  if (!slip) {
    return null;
  }
  const r = UI_STRINGS.readers;

  return (
    <PrintSheet
      formCode="BM2"
      title={r.bm2PrintTitle}
      subtitle={`${r.bm2SlipIdLabel}: ${slip.id} — ${r.readerIdLabel}: ${slip.reader_id}`}
      leftSignatureLabel={UI_STRINGS.common.printReaderSignatureLabel}
      rightSignatureLabel={UI_STRINGS.common.printLibrarianSignatureLabel}
    >
      <table className="w-full border-collapse border border-black text-sm">
        <tbody>
          <tr>
            <td className="w-1/2 border border-black px-3 py-2">
              <span className="font-semibold">{r.readerFullNameLabel}: </span>
              <span>{slip.full_name}</span>
            </td>
            <td className="w-1/2 border border-black px-3 py-2">
              <span className="font-semibold">{r.renewalDateLabel}: </span>
              <span className="tabular-nums">{formatDateVN(slip.renewal_date)}</span>
            </td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-2">
              <span className="font-semibold">{r.oldExpiryLabel}: </span>
              <span className="tabular-nums">{formatDateVN(slip.old_expiry_date)}</span>
            </td>
            <td className="border border-black px-3 py-2">
              <span className="font-semibold">{r.newExpiryLabel}: </span>
              <span className="tabular-nums font-semibold">
                {formatDateVN(slip.new_expiry_date)}
              </span>
            </td>
          </tr>
        </tbody>
      </table>
    </PrintSheet>
  );
}

/**
 * Browser print template for Form BM3 — Reader List ("Danh Sách Độc Giả", MH04, Table 2.5).
 * Strictly renders the 6 BM3 columns and omits the `"Thao tác"` column.
 */
export function ReaderListPrintBM3({ readers }: { readers: readonly ReaderSummary[] }) {
  const r = UI_STRINGS.readers;

  return (
    <PrintSheet
      formCode="BM3"
      title={r.bm3PrintTitle}
      subtitle={r.searchCountSummary(formatIntegerVN(readers.length))}
      rightSignatureLabel={UI_STRINGS.common.printPreparedByLabel}
    >
      <table className="w-full border-collapse border border-black text-xs">
        <thead>
          <tr>
            <th className="w-12 border border-black px-2 py-1.5 text-center font-semibold">
              {UI_STRINGS.common.stt}
            </th>
            <th className="w-28 border border-black px-2 py-1.5 text-left font-semibold">
              {r.colReaderId}
            </th>
            <th className="border border-black px-2 py-1.5 text-left font-semibold">
              {r.colFullName}
            </th>
            <th className="w-32 border border-black px-2 py-1.5 text-left font-semibold">
              {r.colReaderType}
            </th>
            <th className="w-28 border border-black px-2 py-1.5 text-center font-semibold">
              {r.colExpiryDate}
            </th>
            <th className="w-32 border border-black px-2 py-1.5 text-right font-semibold">
              {r.colTotalDebt}
            </th>
          </tr>
        </thead>
        <tbody>
          {readers.map((reader, idx) => (
            <tr key={reader.id}>
              <td className="border border-black px-2 py-1.5 text-center tabular-nums">
                {idx + 1}
              </td>
              <td className="border border-black px-2 py-1.5 font-mono tabular-nums">
                {reader.id}
              </td>
              <td className="border border-black px-2 py-1.5">{reader.full_name}</td>
              <td className="border border-black px-2 py-1.5">{reader.reader_type_name}</td>
              <td className="border border-black px-2 py-1.5 text-center tabular-nums">
                {formatDateVN(reader.card_expiry_date)}
              </td>
              <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                {formatCurrencyVND(reader.total_debt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </PrintSheet>
  );
}
