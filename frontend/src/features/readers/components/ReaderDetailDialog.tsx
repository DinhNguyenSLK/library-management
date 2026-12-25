import { Printer } from "lucide-react";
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
import type { ReaderDetail } from "@/features/readers/api/readers-api";
import {
  formatCurrencyVND,
  formatDateVN,
  formatIntegerVN,
  getTodayIsoVN,
} from "@/lib/formatters";

interface ReaderDetailDialogProps {
  readerId: number | null;
  detail: ReaderDetail | null;
  isLoading: boolean;
  errorMessage: string | null;
  canViewActiveLoans: boolean;
  onClose: () => void;
  onReprint: () => void;
}

/**
 * Full reader profile & BM1 card reprint dialog on MH04.
 */
export function ReaderDetailDialog({
  readerId,
  detail,
  isLoading,
  errorMessage,
  canViewActiveLoans,
  onClose,
  onReprint,
}: ReaderDetailDialogProps) {
  const r = UI_STRINGS.readers;
  const todayIso = getTodayIsoVN();
  const isExpired = detail ? detail.card_expiry_date < todayIso : false;
  const activeLoans =
    canViewActiveLoans && detail?.active_loans != null
      ? detail.active_loans
      : null;

  return (
    <Dialog
      open={readerId !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent
        id="dlgChiTietDocGia"
        data-testid="dlgChiTietDocGia"
        className="max-h-[90vh] max-w-3xl overflow-y-auto print:hidden"
      >
        <DialogHeader>
          <DialogTitle>
            {readerId !== null ? r.readerDetailModalTitle(readerId) : ""}
          </DialogTitle>
          <DialogDescription>{r.readerDetailModalDescription}</DialogDescription>
        </DialogHeader>

        {errorMessage ? (
          <Alert
            id="lblThongBaoChiTietDocGia"
            data-testid="lblThongBaoChiTietDocGia"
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
                  {r.readerIdLabel}: #{detail.id}
                </p>
                <p className="text-base font-semibold text-slate-900">
                  {detail.full_name}
                </p>
                <p className="text-xs text-slate-600">{detail.email}</p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="secondary">{detail.reader_type_name}</Badge>
                <Badge variant={isExpired ? "danger" : "available"}>
                  {isExpired ? r.cardStatusExpired : r.cardStatusValid}
                </Badge>
              </div>
            </div>

            <dl className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/85 bg-white p-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.birthDateLabel}
                </dt>
                <dd className="mt-1 font-medium text-slate-900 tabular-nums">
                  {formatDateVN(detail.birth_date)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.totalDebtLabel}
                </dt>
                <dd
                  className={
                    detail.total_debt > 0
                      ? "mt-1 font-semibold text-red-700 tabular-nums"
                      : "mt-1 font-medium text-slate-900 tabular-nums"
                  }
                >
                  {formatCurrencyVND(detail.total_debt)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.cardCreatedDateLabel}
                </dt>
                <dd className="mt-1 font-medium text-slate-900 tabular-nums">
                  {formatDateVN(detail.card_created_date)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.cardExpiryDateLabel}
                </dt>
                <dd className="mt-1 font-medium text-slate-900 tabular-nums">
                  {formatDateVN(detail.card_expiry_date)}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.addressLabel}
                </dt>
                <dd className="mt-1 font-medium text-slate-900">{detail.address}</dd>
              </div>
            </dl>

            {activeLoans !== null ? (
              <div
                id="secSachDangMuon"
                data-testid="secSachDangMuon"
                className="space-y-2"
              >
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {r.readerActiveLoansTitle(formatIntegerVN(activeLoans.length))}
                </p>
                {activeLoans.length === 0 ? (
                  <p
                    id="lblKhongCoSachDangMuon"
                    data-testid="lblKhongCoSachDangMuon"
                    className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 text-xs text-slate-500"
                  >
                    {r.readerActiveLoansEmpty}
                  </p>
                ) : (
                  <div className="table-flush overflow-hidden rounded-xl border border-slate-200/90 bg-white">
                    <Table
                      id="tblSachDangMuonDocGia"
                      data-testid="tblSachDangMuonDocGia"
                    >
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-28 whitespace-nowrap">
                            {r.colActiveLoanCopyId}
                          </TableHead>
                          <TableHead>{r.colActiveLoanTitle}</TableHead>
                          <TableHead className="w-28 whitespace-nowrap">
                            {r.colActiveLoanBorrowDate}
                          </TableHead>
                          <TableHead className="w-28 whitespace-nowrap">
                            {r.colActiveLoanDueDate}
                          </TableHead>
                          <TableHead className="w-32 whitespace-nowrap text-right">
                            {r.colActiveLoanStatus}
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {activeLoans.map((loan) => {
                          const isOverdue = loan.overdue_days > 0;
                          return (
                            <TableRow
                              key={`${loan.borrow_slip_id}-${loan.copy_id}`}
                              data-testid={`rowSachDangMuonDocGia-${loan.copy_id}`}
                            >
                              <TableCell className="font-mono text-xs font-semibold text-[#2D7A62] tabular-nums whitespace-nowrap">
                                #{loan.copy_id}
                              </TableCell>
                              <TableCell className="font-medium text-slate-900">
                                {loan.title}
                              </TableCell>
                              <TableCell className="text-slate-700 tabular-nums whitespace-nowrap">
                                {formatDateVN(loan.borrow_date)}
                              </TableCell>
                              <TableCell
                                className={
                                  isOverdue
                                    ? "font-semibold text-red-700 tabular-nums whitespace-nowrap"
                                    : "text-slate-700 tabular-nums whitespace-nowrap"
                                }
                              >
                                {formatDateVN(loan.due_date)}
                              </TableCell>
                              <TableCell className="text-right whitespace-nowrap">
                                <Badge variant={isOverdue ? "danger" : "available"}>
                                  {isOverdue
                                    ? r.activeLoanOverdueBadge(
                                        formatIntegerVN(loan.overdue_days)
                                      )
                                    : r.activeLoanOnTimeBadge}
                                </Badge>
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

            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                {r.readerTxSummaryTitle}
              </p>
              <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2">
                  <dt className="text-[11px] text-slate-500">{r.txRenewalsLabel}</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-slate-900 tabular-nums">
                    {formatIntegerVN(detail.transaction_counts.renewals)}
                  </dd>
                </div>
                <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2">
                  <dt className="text-[11px] text-slate-500">{r.txBorrowsLabel}</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-slate-900 tabular-nums">
                    {formatIntegerVN(detail.transaction_counts.borrows)}
                  </dd>
                </div>
                <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2">
                  <dt className="text-[11px] text-slate-500">{r.txReturnsLabel}</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-slate-900 tabular-nums">
                    {formatIntegerVN(detail.transaction_counts.returns)}
                  </dd>
                </div>
                <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2">
                  <dt className="text-[11px] text-slate-500">{r.txFinesLabel}</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-slate-900 tabular-nums">
                    {formatIntegerVN(detail.transaction_counts.fines)}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button
            id="butDongChiTietDocGia"
            data-testid="butDongChiTietDocGia"
            type="button"
            variant="outline"
            onClick={onClose}
          >
            {UI_STRINGS.common.close}
          </Button>
          <Button
            id="butInLaiTheBM1"
            data-testid="butInLaiTheBM1"
            type="button"
            disabled={isLoading || !detail || Boolean(errorMessage)}
            onClick={onReprint}
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>{r.reprintCardButton}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
