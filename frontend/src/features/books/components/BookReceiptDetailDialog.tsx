import { useMemo } from "react";
import { Printer } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { UI_STRINGS } from "@/constants/ui-strings";
import type { BookReceiptRecord } from "@/features/books/api/books-api";
import {
  formatCurrencyVND,
  formatDateVN,
  formatIntegerVN,
} from "@/lib/formatters";

interface BookReceiptDetailDialogProps {
  receiptId: number | null;
  detail: BookReceiptRecord | null;
  isLoading: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onReprint: () => void;
}

/**
 * Detail viewer & BM4 reprint dialog for historical book receipts on MH12.
 */
export function BookReceiptDetailDialog({
  receiptId,
  detail,
  isLoading,
  errorMessage,
  onClose,
  onReprint,
}: BookReceiptDetailDialogProps) {
  const b = UI_STRINGS.books;

  const totalValue = useMemo(() => {
    if (!detail) {
      return 0;
    }
    return detail.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  }, [detail]);

  return (
    <Dialog
      open={receiptId !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent
        id="dlgChiTietPhieuNhap"
        data-testid="dlgChiTietPhieuNhap"
        className="max-w-5xl print:hidden"
      >
        <DialogHeader>
          <DialogTitle>
            {receiptId !== null ? b.receiptDetailModalTitle(receiptId) : ""}
          </DialogTitle>
          <DialogDescription>{b.receiptDetailModalDescription}</DialogDescription>
        </DialogHeader>

        {errorMessage ? (
          <Alert
            id="lblThongBaoChiTietPhieuNhap"
            data-testid="lblThongBaoChiTietPhieuNhap"
            variant="error"
          >
            {errorMessage}
          </Alert>
        ) : isLoading || !detail ? (
          <div className="py-8 text-center text-sm text-slate-500">
            {UI_STRINGS.app.loading}
          </div>
        ) : (
          <div className="min-w-0 space-y-4">
            <dl className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4 sm:grid-cols-4">
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {b.receiptIdLabel}
                </dt>
                <dd
                  data-testid="lblChiTietMaPhieuNhap"
                  className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums"
                >
                  #{detail.receipt_id}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {b.colReceiptDate}
                </dt>
                <dd
                  data-testid="lblChiTietNgayNhap"
                  className="mt-1 text-sm font-semibold text-slate-900 tabular-nums"
                >
                  {formatDateVN(detail.receipt_date)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {b.colTotalCopies}
                </dt>
                <dd className="mt-1 text-sm font-semibold text-[#2D7A62] tabular-nums">
                  {formatIntegerVN(detail.total_copies_created)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {b.colTotalValue}
                </dt>
                <dd className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                  {formatCurrencyVND(totalValue)}
                </dd>
              </div>
            </dl>

            <div className="table-flush min-w-0 overflow-hidden rounded-xl border border-slate-200/90 bg-white">
              <Table
                id="tblChiTietPhieuNhapLichSu"
                data-testid="tblChiTietPhieuNhapLichSu"
              >
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10 px-2.5 text-center">
                      {UI_STRINGS.common.stt}
                    </TableHead>
                    <TableHead className="min-w-[180px] px-3">
                      {b.colBookTitleMeta}
                    </TableHead>
                    <TableHead className="w-32 px-3">{b.colPublisher}</TableHead>
                    <TableHead className="w-20 px-2.5 text-center whitespace-normal leading-tight">
                      {b.colPublishYear}
                    </TableHead>
                    <TableHead className="w-28 px-3 text-right">{b.colPrice}</TableHead>
                    <TableHead className="w-20 px-2.5 text-right whitespace-normal leading-tight">
                      {b.colQuantity}
                    </TableHead>
                    <TableHead className="w-32 px-3 text-right">{b.colLineTotal}</TableHead>
                    <TableHead className="w-44 px-3">{b.colEditionAndCopies}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.items.map((item, idx) => (
                    <TableRow key={`${item.edition_id}-${idx}`}>
                      <TableCell className="px-2.5 py-2.5 text-center text-xs tabular-nums text-slate-400">
                        {idx + 1}
                      </TableCell>
                      <TableCell className="px-3 py-2.5">
                        <div className="font-medium leading-snug text-slate-900">
                          {item.title}
                        </div>
                        <div className="text-xs text-slate-500">
                          {item.genre_name} · {item.authors.join(", ")}
                        </div>
                      </TableCell>
                      <TableCell className="px-3 py-2.5 text-slate-700">
                        {item.publisher}
                      </TableCell>
                      <TableCell className="px-2.5 py-2.5 text-center tabular-nums whitespace-nowrap">
                        {item.publish_year}
                      </TableCell>
                      <TableCell className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                        {formatCurrencyVND(item.price)}
                      </TableCell>
                      <TableCell className="px-2.5 py-2.5 text-right tabular-nums font-medium whitespace-nowrap">
                        {formatIntegerVN(item.quantity)}
                      </TableCell>
                      <TableCell className="px-3 py-2.5 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatCurrencyVND(item.price * item.quantity)}
                      </TableCell>
                      <TableCell className="px-3 py-2.5 font-mono text-xs tabular-nums text-slate-700">
                        <div className="font-semibold text-[#2D7A62]">
                          {b.editionIdPrefix}: #{item.edition_id}
                        </div>
                        <div className="text-slate-600">
                          {b.copyIdsPrefix}: {item.copy_ids.join(", ")}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={5} className="px-3 py-2.5 text-right font-semibold">
                      {b.receiptGrandTotalLabel}:
                    </TableCell>
                    <TableCell className="px-2.5 py-2.5 text-right font-bold tabular-nums text-[#1B4D3E] whitespace-nowrap">
                      {formatIntegerVN(detail.total_copies_created)}
                    </TableCell>
                    <TableCell className="px-3 py-2.5 text-right font-bold tabular-nums text-[#1B4D3E] whitespace-nowrap">
                      {formatCurrencyVND(totalValue)}
                    </TableCell>
                    <TableCell />
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button
            id="butDongChiTietPhieuNhap"
            data-testid="butDongChiTietPhieuNhap"
            type="button"
            variant="outline"
            onClick={onClose}
          >
            {UI_STRINGS.common.close}
          </Button>
          <Button
            id="butInLaiBM4"
            data-testid="butInLaiBM4"
            type="button"
            disabled={isLoading || !detail || Boolean(errorMessage)}
            onClick={onReprint}
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>{b.reprintReceiptButton}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
