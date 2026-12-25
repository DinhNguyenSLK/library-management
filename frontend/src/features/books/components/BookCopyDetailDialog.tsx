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
 * Detail viewer dialog for a single physical book copy (`CUONSACH`) on MH09.
 */
export function BookCopyDetailDialog({
  copyId,
  detail,
  isLoading,
  errorMessage,
  canViewBorrowerInfo,
  onClose,
}: BookCopyDetailDialogProps) {
  const b = UI_STRINGS.books;
  const activeLoan =
    canViewBorrowerInfo &&
    detail?.status === UI_STRINGS.bookCopyStatus.borrowed &&
    detail.current_loan
      ? detail.current_loan
      : null;
  const isOverdue = activeLoan ? activeLoan.overdue_days > 0 : false;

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
        className="max-w-xl print:hidden"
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

            <dl className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/85 bg-white p-4 text-sm sm:grid-cols-2">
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
                  {b.copyEditionIdLabel}
                </dt>
                <dd className="mt-1 font-mono font-medium text-slate-700 tabular-nums">
                  #{detail.edition_id}
                </dd>
              </div>
            </dl>
          </div>
        )}

        <DialogFooter>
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
