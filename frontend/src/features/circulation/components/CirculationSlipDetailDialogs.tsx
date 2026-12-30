import { FileWarning, Lock, Printer } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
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
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { UI_STRINGS } from "@/constants/ui-strings";
import type {
  BorrowSlipDetailResponse,
  FineReceiptResponse,
  ReturnSlipResponse,
} from "@/features/circulation/api/circulation-api";
import {
  formatCurrencyVND,
  formatDateVN,
  formatIntegerVN,
} from "@/lib/formatters";

interface BorrowSlipDetailDialogProps {
  slipId: number | null;
  detail: BorrowSlipDetailResponse | null;
  isLoading: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onReprint: () => void;
}

/**
 * Historical borrow slip detail & BM6 reprint dialog on MH13.
 */
export function BorrowSlipDetailDialog({
  slipId,
  detail,
  isLoading,
  errorMessage,
  onClose,
  onReprint,
}: BorrowSlipDetailDialogProps) {
  const c = UI_STRINGS.circulation;
  const b = UI_STRINGS.books;
  const r = UI_STRINGS.readers;

  return (
    <Dialog
      open={slipId !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent
        id="dlgChiTietPhieuMuon"
        data-testid="dlgChiTietPhieuMuon"
        className="max-w-3xl print:hidden"
      >
        <DialogHeader>
          <DialogTitle>
            {slipId !== null ? c.borrowDetailModalTitle(slipId) : ""}
          </DialogTitle>
          <DialogDescription>{c.borrowDetailModalDescription}</DialogDescription>
        </DialogHeader>

        {errorMessage ? (
          <Alert
            id="lblThongBaoChiTietPhieuMuon"
            data-testid="lblThongBaoChiTietPhieuMuon"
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
            <dl className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {c.borrowSlipIdLabel}
                </dt>
                <dd className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">
                  #{detail.borrow_slip_id}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.readerFullNameLabel}
                </dt>
                <dd className="mt-1 font-semibold text-slate-900">
                  <span className="font-mono text-xs text-[#2D7A62] tabular-nums">
                    #{detail.reader_id}
                  </span>{" "}
                  {detail.full_name}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {c.borrowDateLabel}
                </dt>
                <dd className="mt-1 font-medium text-slate-900 tabular-nums">
                  {formatDateVN(detail.borrow_date)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {c.dueDateLabel}
                </dt>
                <dd className="mt-1 font-semibold text-[#2D7A62] tabular-nums">
                  {formatDateVN(detail.due_date)}
                </dd>
              </div>
            </dl>

            <div className="table-flush min-w-0 overflow-hidden rounded-xl border border-slate-200/90 bg-white">
              <Table
                id="tblChiTietPhieuMuonLichSu"
                data-testid="tblChiTietPhieuMuonLichSu"
              >
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12 text-center">
                      {UI_STRINGS.common.stt}
                    </TableHead>
                    <TableHead className="w-24">{b.colCopyId}</TableHead>
                    <TableHead>{b.colBookTitle}</TableHead>
                    <TableHead className="w-24 text-center">{b.colGenre}</TableHead>
                    <TableHead>{b.colAuthors}</TableHead>
                    <TableHead className="w-36 text-right">
                      {c.colBorrowProgress}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.items.map((item, idx) => (
                    <TableRow key={item.copy_id}>
                      <TableCell className="text-center text-xs tabular-nums text-slate-400">
                        {idx + 1}
                      </TableCell>
                      <TableCell className="font-mono text-sm font-medium text-slate-700 tabular-nums">
                        {item.copy_id}
                      </TableCell>
                      <TableCell className="font-medium text-slate-900">
                        {item.title}
                      </TableCell>
                      <TableCell className="text-center">
                        <Badge variant="secondary">{item.genre_name}</Badge>
                      </TableCell>
                      <TableCell className="text-slate-700">
                        {item.authors.join(", ")}
                      </TableCell>
                      <TableCell className="text-right">
                        {item.is_returned ? (
                          <div className="flex flex-col items-end gap-0.5">
                            <Badge variant="available">
                              {c.borrowCopyReturnedBadge}
                            </Badge>
                            {item.return_date ? (
                              <span className="text-[11px] text-slate-500 tabular-nums">
                                {formatDateVN(item.return_date)}
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <Badge variant="borrowed">
                            {c.borrowCopyBorrowingBadge}
                          </Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button
            id="butDongChiTietPhieuMuon"
            data-testid="butDongChiTietPhieuMuon"
            type="button"
            variant="outline"
            onClick={onClose}
          >
            {UI_STRINGS.common.close}
          </Button>
          <Button
            id="butInLaiBM6"
            data-testid="butInLaiBM6"
            type="button"
            disabled={isLoading || !detail || Boolean(errorMessage)}
            onClick={onReprint}
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>{c.reprintBorrowButton}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface ReturnSlipDetailDialogProps {
  slipId: number | null;
  detail: ReturnSlipResponse | null;
  isLoading: boolean;
  errorMessage: string | null;
  canOpenLossRecord: boolean;
  onClose: () => void;
  onReprint: () => void;
  onOpenLossRecord: (lossRecordId: number) => void;
}

/**
 * Historical return slip detail & BM7 reprint dialog on MH14.
 */
export function ReturnSlipDetailDialog({
  slipId,
  detail,
  isLoading,
  errorMessage,
  canOpenLossRecord,
  onClose,
  onReprint,
  onOpenLossRecord,
}: ReturnSlipDetailDialogProps) {
  const c = UI_STRINGS.circulation;
  const b = UI_STRINGS.books;
  const r = UI_STRINGS.readers;

  return (
    <Dialog
      open={slipId !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent
        id="dlgChiTietPhieuTra"
        data-testid="dlgChiTietPhieuTra"
        className="max-w-5xl print:hidden"
      >
        <DialogHeader>
          <DialogTitle>
            {slipId !== null ? c.returnDetailModalTitle(slipId) : ""}
          </DialogTitle>
          <DialogDescription>{c.returnDetailModalDescription}</DialogDescription>
        </DialogHeader>

        {errorMessage ? (
          <Alert
            id="lblThongBaoChiTietPhieuTra"
            data-testid="lblThongBaoChiTietPhieuTra"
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
            <dl className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {c.returnSlipIdLabel}
                </dt>
                <dd className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">
                  #{detail.return_slip_id}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.readerFullNameLabel}
                </dt>
                <dd className="mt-1 font-semibold text-slate-900">
                  <span className="font-mono text-xs text-[#2D7A62] tabular-nums">
                    #{detail.reader_id}
                  </span>{" "}
                  {detail.full_name}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {c.returnDateLabel}
                </dt>
                <dd className="mt-1 font-medium text-slate-900 tabular-nums">
                  {formatDateVN(detail.return_date)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {c.periodFineLabel}
                </dt>
                <dd
                  className={
                    detail.period_fine_total > 0
                      ? "mt-1 font-semibold text-red-700 tabular-nums"
                      : "mt-1 font-semibold text-slate-900 tabular-nums"
                  }
                >
                  {formatCurrencyVND(detail.period_fine_total)}
                </dd>
              </div>
            </dl>

            <div className="table-flush min-w-0 overflow-hidden rounded-xl border border-slate-200/90 bg-white">
              <Table
                id="tblChiTietPhieuTraLichSu"
                data-testid="tblChiTietPhieuTraLichSu"
              >
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10 px-2.5 text-center">
                      {UI_STRINGS.common.stt}
                    </TableHead>
                    <TableHead className="w-16 px-2.5 whitespace-normal leading-tight">
                      {b.colCopyId}
                    </TableHead>
                    <TableHead className="min-w-[160px] px-2.5">
                      {b.colBookTitle}
                    </TableHead>
                    <TableHead className="w-24 px-2.5 text-center whitespace-normal leading-tight">
                      {c.colBorrowDate}
                    </TableHead>
                    <TableHead className="w-16 px-2 text-right whitespace-normal leading-tight">
                      {c.colBorrowDays}
                    </TableHead>
                    <TableHead className="w-24 px-2.5">
                      {c.colReturnCondition}
                    </TableHead>
                    <TableHead className="w-24 px-2.5 text-right whitespace-normal leading-tight">
                      {c.colLateFine}
                    </TableHead>
                    <TableHead className="w-28 px-2.5 text-right whitespace-normal leading-tight">
                      {c.colCompensation}
                    </TableHead>
                    {canOpenLossRecord ? (
                      <TableHead className="w-28 px-2.5 text-right whitespace-nowrap">
                        {c.colLossRecordAction}
                      </TableHead>
                    ) : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {detail.items.map((item, idx) => (
                    <TableRow key={item.borrow_detail_id}>
                      <TableCell className="px-2.5 py-2.5 text-center text-xs tabular-nums text-slate-400">
                        {idx + 1}
                      </TableCell>
                      <TableCell className="px-2.5 py-2.5 font-mono text-sm font-medium text-slate-700 tabular-nums whitespace-nowrap">
                        {item.copy_id}
                      </TableCell>
                      <TableCell className="px-2.5 py-2.5 font-medium leading-snug text-slate-900">
                        {item.title}
                      </TableCell>
                      <TableCell className="px-2.5 py-2.5 text-center text-xs tabular-nums whitespace-nowrap text-slate-700">
                        {formatDateVN(item.borrow_date)}
                      </TableCell>
                      <TableCell className="px-2 py-2.5 text-right text-sm tabular-nums whitespace-nowrap text-slate-700">
                        {formatIntegerVN(item.borrow_days)}
                      </TableCell>
                      <TableCell className="px-2.5 py-2.5 whitespace-nowrap">
                        <Badge
                          variant={
                            item.return_condition === UI_STRINGS.returnCondition.normal
                              ? "available"
                              : "danger"
                          }
                        >
                          {item.applied_damage_rate !== null &&
                          item.applied_damage_rate !== undefined
                            ? c.conditionWithDamageRate(
                                item.return_condition,
                                item.applied_damage_rate
                              )
                            : item.return_condition}
                        </Badge>
                      </TableCell>
                      <TableCell className="px-2.5 py-2.5 text-right text-xs tabular-nums whitespace-nowrap text-slate-800">
                        {formatCurrencyVND(item.late_fine)}
                      </TableCell>
                      <TableCell className="px-2.5 py-2.5 text-right text-xs tabular-nums whitespace-nowrap text-slate-800">
                        {formatCurrencyVND(item.compensation_amount)}
                      </TableCell>
                      {canOpenLossRecord ? (
                        <TableCell className="px-2.5 py-2.5 text-right whitespace-nowrap">
                          {item.loss_record_id !== null ? (
                            <Button
                              id={`butXemBM9LichSu-${item.loss_record_id}`}
                              data-testid={`butXemBM9LichSu-${item.loss_record_id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 border-amber-200 px-2 text-xs text-amber-800 hover:bg-amber-50"
                              onClick={() => onOpenLossRecord(item.loss_record_id!)}
                            >
                              <FileWarning className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{c.openLossRecordButton}</span>
                            </Button>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <p className="flex items-center gap-1.5 text-xs text-slate-500">
              <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <span>{c.returnHistoryManageNotice}</span>
            </p>
          </div>
        )}

        <DialogFooter>
          <Button
            id="butDongChiTietPhieuTra"
            data-testid="butDongChiTietPhieuTra"
            type="button"
            variant="outline"
            onClick={onClose}
          >
            {UI_STRINGS.common.close}
          </Button>
          <Button
            id="butInLaiBM7"
            data-testid="butInLaiBM7"
            type="button"
            disabled={isLoading || !detail || Boolean(errorMessage)}
            onClick={onReprint}
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>{c.reprintReturnButton}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface FineReceiptDetailDialogProps {
  receipt: FineReceiptResponse | null;
  onClose: () => void;
  onReprint: () => void;
}

/**
 * Historical fine receipt detail & BM8 reprint dialog on MH16.
 */
export function FineReceiptDetailDialog({
  receipt,
  onClose,
  onReprint,
}: FineReceiptDetailDialogProps) {
  const c = UI_STRINGS.circulation;
  const r = UI_STRINGS.readers;

  return (
    <Dialog
      open={receipt !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent
        id="dlgChiTietPhieuThu"
        data-testid="dlgChiTietPhieuThu"
        className="max-w-lg print:hidden"
      >
        <DialogHeader>
          <DialogTitle>
            {receipt ? c.fineDetailModalTitle(receipt.fine_receipt_id) : ""}
          </DialogTitle>
          <DialogDescription>{c.fineDetailModalDescription}</DialogDescription>
        </DialogHeader>

        {receipt ? (
          <div className="space-y-3">
            {receipt.is_voided ? (
              <Alert variant="error">
                <div className="font-semibold">
                  {c.fineVoidedBadge} — {c.fineVoidAuditLabel}
                </div>
                <div className="mt-1 text-xs">
                  {c.fineVoidReasonLabel}:{" "}
                  <span className="font-medium">{receipt.void_reason || "—"}</span>
                  {receipt.voided_by ? ` · Người hủy: ${receipt.voided_by}` : ""}
                </div>
              </Alert>
            ) : null}
            <dl className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {c.fineSlipIdLabel}
                </dt>
                <dd className="mt-1 flex items-center gap-2 font-mono font-semibold text-slate-900 tabular-nums">
                  <span>#{receipt.fine_receipt_id}</span>
                  <Badge variant={receipt.is_voided ? "danger" : "available"}>
                    {receipt.is_voided ? c.fineVoidedBadge : c.fineActiveBadge}
                  </Badge>
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {c.fineDateLabel}
                </dt>
                <dd className="mt-1 font-medium text-slate-900 tabular-nums">
                  {formatDateVN(receipt.collection_date)}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.readerFullNameLabel}
                </dt>
                <dd className="mt-1 font-semibold text-slate-900">
                  <span className="font-mono text-xs text-[#2D7A62] tabular-nums">
                    #{receipt.reader_id}
                  </span>{" "}
                  {receipt.full_name}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {c.fineDebtBeforeLabel}
                </dt>
                <dd className="mt-1 font-medium text-slate-800 tabular-nums">
                  {formatCurrencyVND(receipt.debt_before)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {c.fineAmountLabel}
                </dt>
                <dd className="mt-1 font-semibold text-[#2D7A62] tabular-nums">
                  {formatCurrencyVND(receipt.amount_collected)}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {c.fineRemainingLabel}
                </dt>
                <dd
                  className={
                    receipt.remaining_debt > 0
                      ? "mt-1 font-semibold text-red-700 tabular-nums"
                      : "mt-1 font-semibold text-slate-900 tabular-nums"
                  }
                >
                  {formatCurrencyVND(receipt.remaining_debt)}
                </dd>
              </div>
            </dl>
            <p className="flex items-center gap-1.5 text-xs text-slate-500">
              <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <span>{c.fineHistoryAuditNotice}</span>
            </p>
          </div>
        ) : null}

        <DialogFooter>
          <Button
            id="butDongChiTietPhieuThu"
            data-testid="butDongChiTietPhieuThu"
            type="button"
            variant="outline"
            onClick={onClose}
          >
            {UI_STRINGS.common.close}
          </Button>
          <Button
            id="butInLaiBM8"
            data-testid="butInLaiBM8"
            type="button"
            disabled={!receipt || Boolean(receipt.is_voided)}
            title={
              receipt?.is_voided
                ? UI_STRINGS.common.disabledReasons.fineVoidedNoReprint
                : undefined
            }
            onClick={onReprint}
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>{c.reprintFineButton}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
