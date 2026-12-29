import { BookCheck, BookUp } from "lucide-react";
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
import type { BookCopyDetail, BookCopyStatus } from "@/features/books/api/books-api";
import {
  formatCurrencyVND,
  formatDateVN,
  formatIntegerVN,
} from "@/lib/formatters";

interface BookCopyDetailDialogProps {
  copyId: number | null;
  detail: BookCopyDetail | null;
  isLoading: boolean;
  errorMessage: string | null;
  canViewBorrowerInfo: boolean;
  canBorrowBooks?: boolean;
  canReturnBooks?: boolean;
  onQuickBorrow?: () => void;
  onQuickReturn?: (readerId: number) => void;
  onClose: () => void;
}

function getStatusBadgeVariant(
  status: BookCopyStatus
): "available" | "borrowed" | "retired" {
  if (status === UI_STRINGS.bookCopyStatus.available) {
    return "available";
  }
  if (status === UI_STRINGS.bookCopyStatus.borrowed) {
    return "borrowed";
  }
  return "retired";
}

/**
 * Detail viewer dialog for a single physical book copy (`CUONSACH`) on MH09,
 * including active loan, retirement reason, and RBAC-masked circulation history.
 */
export function BookCopyDetailDialog({
  copyId,
  detail,
  isLoading,
  errorMessage,
  canViewBorrowerInfo,
  canBorrowBooks = false,
  canReturnBooks = false,
  onQuickBorrow,
  onQuickReturn,
  onClose,
}: BookCopyDetailDialogProps) {
  const b = UI_STRINGS.books;
  const c = UI_STRINGS.circulation;
  const r = UI_STRINGS.readers;

  const activeLoan =
    canViewBorrowerInfo &&
    detail?.status === UI_STRINGS.bookCopyStatus.borrowed &&
    detail.current_loan
      ? detail.current_loan
      : null;
  const isOverdue = activeLoan ? activeLoan.overdue_days > 0 : false;
  const retirementInfo =
    detail?.status === UI_STRINGS.bookCopyStatus.retired && detail.retirement_info
      ? detail.retirement_info
      : null;
  const loanHistory = detail?.loan_history ?? null;

  return (
    <Dialog
      open={copyId !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent
        id="dlgChiTietCuonSach"
        data-testid="dlgChiTietCuonSach"
        className="max-h-[90vh] max-w-3xl overflow-y-auto print:hidden"
      >
        <DialogHeader>
          <DialogTitle>
            {copyId !== null ? b.copyDetailModalTitle(copyId) : ""}
          </DialogTitle>
          <DialogDescription>{b.copyDetailModalDescription}</DialogDescription>
        </DialogHeader>

        {errorMessage ? (
          <Alert
            id="lblThongBaoChiTietCuonSach"
            data-testid="lblThongBaoChiTietCuonSach"
            variant="error"
          >
            {errorMessage}
          </Alert>
        ) : isLoading || !detail ? (
          <div className="py-8 text-center text-sm text-slate-500">
            {UI_STRINGS.app.loading}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4">
              <div className="space-y-1">
                <p className="font-mono text-xs font-semibold text-[#2D7A62] tabular-nums">
                  {b.copyIdLabel}: #{detail.copy_id}
                </p>
                <p className="text-base font-semibold text-slate-900">
                  {detail.title}
                </p>
                <p className="text-xs text-slate-600">
                  {b.colGenre}: {detail.genre_name} · {b.colAuthors}:{" "}
                  {detail.authors.join(", ")}
                </p>
              </div>
              <Badge variant={getStatusBadgeVariant(detail.status)}>
                {detail.status}
              </Badge>
            </div>

            {activeLoan ? (
              <div
                id="secThongTinDangMuon"
                data-testid="secThongTinDangMuon"
                className={
                  isOverdue
                    ? "space-y-3 rounded-xl border border-red-200/85 bg-red-50/40 p-4 text-sm"
                    : "space-y-3 rounded-xl border border-sky-200/85 bg-sky-50/40 p-4 text-sm"
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                    {b.copyActiveLoanSectionTitle}
                  </p>
                  <Badge
                    id="lblTrangThaiHanTra"
                    data-testid="lblTrangThaiHanTra"
                    variant={isOverdue ? "danger" : "available"}
                  >
                    {isOverdue
                      ? b.copyActiveLoanOverdueBadge(
                          formatIntegerVN(activeLoan.overdue_days)
                        )
                      : b.copyActiveLoanOnTimeBadge}
                  </Badge>
                </div>

                <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      {b.copyActiveLoanReaderLabel}
                    </dt>
                    <dd
                      id="lblNguoiDangMuon"
                      data-testid="lblNguoiDangMuon"
                      className="mt-1 font-medium text-slate-900"
                    >
                      <span className="font-mono text-xs font-semibold text-[#2D7A62] tabular-nums">
                        #{activeLoan.reader_id}
                      </span>{" "}
                      – {activeLoan.reader_full_name}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      {b.copyActiveLoanSlipIdLabel}
                    </dt>
                    <dd
                      id="lblMaPhieuMuonHienTai"
                      data-testid="lblMaPhieuMuonHienTai"
                      className="mt-1 font-mono font-medium text-slate-900 tabular-nums"
                    >
                      #{activeLoan.borrow_slip_id}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      {b.copyActiveLoanBorrowDateLabel}
                    </dt>
                    <dd
                      id="lblNgayMuonHienTai"
                      data-testid="lblNgayMuonHienTai"
                      className="mt-1 font-medium text-slate-900 tabular-nums"
                    >
                      {formatDateVN(activeLoan.borrow_date)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      {b.copyActiveLoanDueDateLabel}
                    </dt>
                    <dd
                      id="lblHanTraHienTai"
                      data-testid="lblHanTraHienTai"
                      className={
                        isOverdue
                          ? "mt-1 font-semibold text-red-700 tabular-nums"
                          : "mt-1 font-medium text-slate-900 tabular-nums"
                      }
                    >
                      {formatDateVN(activeLoan.due_date)}
                    </dd>
                  </div>
                </dl>
              </div>
            ) : null}

            {retirementInfo ? (
              <div
                id="secNguyenNhanNgungLuuHanh"
                data-testid="secNguyenNhanNgungLuuHanh"
                className={
                  retirementInfo.reason_type === "reader_loss_damage"
                    ? "space-y-2.5 rounded-xl border border-red-200/85 bg-red-50/45 p-4 text-sm"
                    : "space-y-2 rounded-xl border border-amber-200/85 bg-amber-50/45 p-4 text-sm"
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                    {b.copyRetirementSectionTitle}
                  </p>
                  <Badge
                    variant={
                      retirementInfo.reason_type === "reader_loss_damage"
                        ? "danger"
                        : "warning"
                    }
                  >
                    {retirementInfo.reason_type === "reader_loss_damage"
                      ? b.copyRetiredByReaderBadge(
                          retirementInfo.book_condition ?? UI_STRINGS.returnCondition.lost
                        )
                      : b.copyRetiredInStockBadge}
                  </Badge>
                </div>

                {retirementInfo.reason_type === "reader_loss_damage" ? (
                  <dl className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
                    {canViewBorrowerInfo &&
                    retirementInfo.reader_id != null &&
                    retirementInfo.reader_full_name ? (
                      <div>
                        <dt className="font-semibold uppercase tracking-wider text-slate-500">
                          {r.readerFullNameLabel}
                        </dt>
                        <dd className="mt-0.5 font-medium text-slate-900">
                          <span className="font-mono text-[#2D7A62] tabular-nums">
                            #{retirementInfo.reader_id}
                          </span>{" "}
                          – {retirementInfo.reader_full_name}
                        </dd>
                      </div>
                    ) : null}
                    {retirementInfo.return_date ? (
                      <div>
                        <dt className="font-semibold uppercase tracking-wider text-slate-500">
                          {c.returnDateLabel}
                        </dt>
                        <dd className="mt-0.5 font-medium text-slate-900 tabular-nums">
                          {formatDateVN(retirementInfo.return_date)}
                        </dd>
                      </div>
                    ) : null}
                    {retirementInfo.loss_record_id != null ? (
                      <div>
                        <dt className="font-semibold uppercase tracking-wider text-slate-500">
                          {b.copyLossRecordRefLabel}
                        </dt>
                        <dd className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                          #{retirementInfo.loss_record_id}
                        </dd>
                      </div>
                    ) : null}
                    {retirementInfo.compensation_amount != null ? (
                      <div>
                        <dt className="font-semibold uppercase tracking-wider text-slate-500">
                          {c.colCompensation}
                        </dt>
                        <dd className="mt-0.5 font-semibold text-red-700 tabular-nums">
                          {formatCurrencyVND(retirementInfo.compensation_amount)}
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                ) : (
                  <p className="text-xs text-slate-700">{b.copyRetiredInStockDesc}</p>
                )}
              </div>
            ) : null}

            <dl className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/85 bg-white p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {b.publisherLabel}
                </dt>
                <dd className="mt-1 font-medium text-slate-900">
                  {detail.publisher}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {b.publishYearLabel}
                </dt>
                <dd className="mt-1 font-medium text-slate-900 tabular-nums">
                  {detail.publish_year}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {b.priceShortLabel}
                </dt>
                <dd className="mt-1 font-semibold text-slate-900 tabular-nums">
                  {formatCurrencyVND(detail.price)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {b.receiptDateLabel}
                </dt>
                <dd className="mt-1 font-medium text-slate-900 tabular-nums">
                  {formatDateVN(detail.receipt_date)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {b.copyLastReturnDateLabel}
                </dt>
                <dd className="mt-1 font-medium text-slate-700 tabular-nums">
                  {detail.last_return_date
                    ? formatDateVN(detail.last_return_date)
                    : b.copyNeverReturnedPlaceholder}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {detail.receipt_id != null
                    ? `${b.copyEditionIdLabel} / ${b.copyReceiptIdLabel}`
                    : b.copyEditionIdLabel}
                </dt>
                <dd className="mt-1 font-mono font-medium text-slate-700 tabular-nums">
                  #{detail.edition_id}
                  {detail.receipt_id != null ? ` · PN #${detail.receipt_id}` : ""}
                </dd>
              </div>
            </dl>

            {/* Copy Circulation Activity History (`quá trình hoạt động của cuốn sách`, Slide 23) */}
            {loanHistory !== null ? (
              <div
                id="secLichSuLuuHanhCuonSach"
                data-testid="secLichSuLuuHanhCuonSach"
                className="space-y-2"
              >
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {b.copyLoanHistoryTitle(formatIntegerVN(loanHistory.length))}
                </p>
                {loanHistory.length === 0 ? (
                  <p className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 text-xs text-slate-500">
                    {b.copyLoanHistoryEmpty}
                  </p>
                ) : (
                  <div className="table-flush overflow-hidden rounded-xl border border-slate-200/90 bg-white">
                    <Table
                      id="tblLichSuLuuHanhCuonSach"
                      data-testid="tblLichSuLuuHanhCuonSach"
                      wrapperClassName="max-h-60 overflow-y-auto"
                    >
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-20 whitespace-nowrap">
                            {r.colHistorySlipId}
                          </TableHead>
                          <TableHead>{r.readerFullNameLabel}</TableHead>
                          <TableHead className="w-24 whitespace-nowrap">
                            {c.colBorrowDate}
                          </TableHead>
                          <TableHead className="w-28 whitespace-nowrap">
                            {r.colHistoryReturnDate}
                          </TableHead>
                          <TableHead className="w-28 text-right whitespace-nowrap">
                            {r.colHistoryFeeTotal}
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {loanHistory.map((turn, idx) => {
                          const totalFee = turn.late_fine + turn.compensation_amount;
                          const isLoss =
                            turn.return_condition === UI_STRINGS.returnCondition.lost ||
                            turn.return_condition === UI_STRINGS.returnCondition.damaged;
                          const isReturned = turn.return_date !== null;
                          return (
                            <TableRow
                              key={`${turn.borrow_slip_id}-${idx}`}
                              className={
                                isReturned
                                  ? "bg-slate-50/60 opacity-75 transition-opacity hover:opacity-100"
                                  : undefined
                              }
                            >
                              <TableCell className="font-mono text-xs font-medium text-slate-700 tabular-nums whitespace-nowrap">
                                #{turn.borrow_slip_id}
                              </TableCell>
                              <TableCell className="text-xs">
                                {canViewBorrowerInfo &&
                                turn.reader_id != null &&
                                turn.reader_full_name ? (
                                  <span className="font-medium text-slate-900">
                                    <span className="font-mono text-[#2D7A62] tabular-nums">
                                      #{turn.reader_id}
                                    </span>{" "}
                                    – {turn.reader_full_name}
                                  </span>
                                ) : (
                                  <span className="italic text-slate-400">
                                    {b.copyMaskedReaderLabel}
                                  </span>
                                )}
                              </TableCell>
                              <TableCell className="text-xs text-slate-700 tabular-nums whitespace-nowrap">
                                {formatDateVN(turn.borrow_date)}
                              </TableCell>
                              <TableCell className="text-xs whitespace-nowrap">
                                <div className="tabular-nums text-slate-700">
                                  {turn.return_date
                                    ? formatDateVN(turn.return_date)
                                    : "—"}
                                </div>
                                <Badge
                                  variant={
                                    turn.return_condition === null
                                      ? "borrowed"
                                      : isLoss
                                        ? "danger"
                                        : "available"
                                  }
                                  className="mt-0.5 text-[10px]"
                                >
                                  {turn.return_condition ?? c.borrowCopyBorrowingBadge}
                                </Badge>
                              </TableCell>
                              <TableCell
                                className={
                                  totalFee > 0
                                    ? "text-right text-xs font-semibold text-red-700 tabular-nums whitespace-nowrap"
                                    : "text-right text-xs text-slate-600 tabular-nums whitespace-nowrap"
                                }
                              >
                                {formatCurrencyVND(totalFee)}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        )}

        <DialogFooter className="flex-wrap gap-2">
          {detail &&
          detail.status === UI_STRINGS.bookCopyStatus.available &&
          canBorrowBooks &&
          onQuickBorrow ? (
            <Button
              id="butChoMuonCuonSach"
              data-testid="butChoMuonCuonSach"
              type="button"
              variant="secondary"
              onClick={onQuickBorrow}
            >
              <BookUp className="h-4 w-4" aria-hidden="true" />
              <span>{b.quickBorrowCopyButton}</span>
            </Button>
          ) : null}
          {activeLoan && canReturnBooks && onQuickReturn ? (
            <Button
              id="butChuyenNhanTraCuonSach"
              data-testid="butChuyenNhanTraCuonSach"
              type="button"
              variant="secondary"
              onClick={() => onQuickReturn(activeLoan.reader_id)}
            >
              <BookCheck className="h-4 w-4" aria-hidden="true" />
              <span>{b.quickReturnCopyButton}</span>
            </Button>
          ) : null}
          <Button
            id="butDongChiTietCuonSach"
            data-testid="butDongChiTietCuonSach"
            type="button"
            variant="outline"
            onClick={onClose}
          >
            {UI_STRINGS.common.close}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
