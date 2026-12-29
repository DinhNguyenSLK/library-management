import { useEffect, useState } from "react";
import {
  BookCheck,
  BookUp,
  CalendarClock,
  Printer,
  ReceiptText,
} from "lucide-react";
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
import { cn } from "@/lib/utils";

type ReaderActivityTab = "overview" | "loans" | "renewals" | "fines";

interface ReaderDetailDialogProps {
  readerId: number | null;
  detail: ReaderDetail | null;
  isLoading: boolean;
  errorMessage: string | null;
  canViewActiveLoans: boolean;
  canBorrowBooks?: boolean;
  canReturnBooks?: boolean;
  canRenewReader?: boolean;
  canCollectFines?: boolean;
  onQuickBorrow?: (readerId: number) => void;
  onQuickReturn?: (readerId: number) => void;
  onQuickRenew?: (readerId: number) => void;
  onQuickFine?: (readerId: number) => void;
  onClose: () => void;
  onReprint: () => void;
}

/**
 * Full reader profile, RBAC-gated activity history tabs, quick actions & BM1 card reprint dialog on MH04.
 */
export function ReaderDetailDialog({
  readerId,
  detail,
  isLoading,
  errorMessage,
  canViewActiveLoans,
  canBorrowBooks = false,
  canReturnBooks = false,
  canRenewReader = false,
  canCollectFines = false,
  onQuickBorrow,
  onQuickReturn,
  onQuickRenew,
  onQuickFine,
  onClose,
  onReprint,
}: ReaderDetailDialogProps) {
  const r = UI_STRINGS.readers;
  const c = UI_STRINGS.circulation;
  const todayIso = getTodayIsoVN();
  const [activeTab, setActiveTab] = useState<ReaderActivityTab>("overview");

  useEffect(() => {
    setActiveTab("overview");
  }, [readerId]);

  const isExpired = detail ? detail.card_expiry_date < todayIso : false;
  const activeLoans =
    canViewActiveLoans && detail?.active_loans != null
      ? detail.active_loans
      : null;
  const loanHistory =
    canViewActiveLoans && detail?.loan_history != null
      ? detail.loan_history
      : null;
  const renewalHistory =
    canRenewReader && detail?.renewal_history != null
      ? detail.renewal_history
      : detail?.renewal_history ?? null;
  const fineHistory =
    canCollectFines && detail?.fine_history != null
      ? detail.fine_history
      : detail?.fine_history ?? null;

  const hasHistoryTabs =
    loanHistory !== null || renewalHistory !== null || fineHistory !== null;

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
        className="max-h-[90vh] max-w-4xl overflow-y-auto print:hidden"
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

            {/* Quick Contextual Action Bar */}
            {(canBorrowBooks || canReturnBooks || canRenewReader || canCollectFines) ? (
              <div className="flex flex-wrap items-center gap-2">
                {canBorrowBooks && !isExpired && onQuickBorrow ? (
                  <Button
                    id="butMuonNgayChiTiet"
                    data-testid="butMuonNgayChiTiet"
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 border-[#BFE0D4] bg-[#ECF6F2]/65 text-xs text-[#1B4D3E] hover:border-[#2D7A62] hover:bg-[#ECF6F2]"
                    onClick={() => onQuickBorrow(detail.id)}
                  >
                    <BookUp className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{r.quickBorrowButton}</span>
                  </Button>
                ) : null}
                {canReturnBooks &&
                activeLoans !== null &&
                activeLoans.length > 0 &&
                onQuickReturn ? (
                  <Button
                    id="butTraNgayChiTiet"
                    data-testid="butTraNgayChiTiet"
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => onQuickReturn(detail.id)}
                  >
                    <BookCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{r.quickReturnButton}</span>
                  </Button>
                ) : null}
                {canRenewReader && onQuickRenew ? (
                  <Button
                    id="butGiaHanChiTiet"
                    data-testid="butGiaHanChiTiet"
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => onQuickRenew(detail.id)}
                  >
                    <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{r.renewButton}</span>
                  </Button>
                ) : null}
                {canCollectFines && detail.total_debt > 0 && onQuickFine ? (
                  <Button
                    id="butThuPhatChiTiet"
                    data-testid="butThuPhatChiTiet"
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 border-red-200 bg-red-50/60 text-xs text-red-700 hover:border-red-300 hover:bg-red-50"
                    onClick={() => onQuickFine(detail.id)}
                  >
                    <ReceiptText className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{r.collectFineButton}</span>
                  </Button>
                ) : null}
              </div>
            ) : null}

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

            {/* Activity History Tabs (`quá trình hoạt động của đối tượng`, Slide 23) */}
            {hasHistoryTabs ? (
              <div
                role="tablist"
                aria-label={r.readerTxSummaryTitle}
                className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200/85 bg-slate-100/75 p-1"
              >
                <button
                  id="tabDocGiaTongQuan"
                  data-testid="tabDocGiaTongQuan"
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "overview"}
                  onClick={() => setActiveTab("overview")}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                    activeTab === "overview"
                      ? "bg-white font-semibold text-[#1B4D3E] shadow-xs"
                      : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
                  )}
                >
                  {r.tabOverview}
                </button>
                {loanHistory !== null ? (
                  <button
                    id="tabDocGiaLichSuMuonTra"
                    data-testid="tabDocGiaLichSuMuonTra"
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "loans"}
                    onClick={() => setActiveTab("loans")}
                    className={cn(
                      "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer tabular-nums",
                      activeTab === "loans"
                        ? "bg-white font-semibold text-[#1B4D3E] shadow-xs"
                        : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
                    )}
                  >
                    {r.tabLoanHistory(formatIntegerVN(loanHistory.length))}
                  </button>
                ) : null}
                {renewalHistory !== null ? (
                  <button
                    id="tabDocGiaLichSuGiaHan"
                    data-testid="tabDocGiaLichSuGiaHan"
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "renewals"}
                    onClick={() => setActiveTab("renewals")}
                    className={cn(
                      "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer tabular-nums",
                      activeTab === "renewals"
                        ? "bg-white font-semibold text-[#1B4D3E] shadow-xs"
                        : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
                    )}
                  >
                    {r.tabRenewals(formatIntegerVN(renewalHistory.length))}
                  </button>
                ) : null}
                {fineHistory !== null ? (
                  <button
                    id="tabDocGiaLichSuThuPhat"
                    data-testid="tabDocGiaLichSuThuPhat"
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "fines"}
                    onClick={() => setActiveTab("fines")}
                    className={cn(
                      "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer tabular-nums",
                      activeTab === "fines"
                        ? "bg-white font-semibold text-[#1B4D3E] shadow-xs"
                        : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
                    )}
                  >
                    {r.tabFines(formatIntegerVN(fineHistory.length))}
                  </button>
                ) : null}
              </div>
            ) : null}

            {activeTab === "overview" ? (
              <>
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
                                  className={isOverdue ? "bg-red-50/45" : undefined}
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
              </>
            ) : null}

            {activeTab === "loans" && loanHistory !== null ? (
              loanHistory.length === 0 ? (
                <p className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 text-xs text-slate-500">
                  {r.loanHistoryEmpty}
                </p>
              ) : (
                <div className="table-flush overflow-hidden rounded-xl border border-slate-200/90 bg-white">
                  <Table
                    id="tblLichSuMuonTraDocGia"
                    data-testid="tblLichSuMuonTraDocGia"
                    wrapperClassName="max-h-72 overflow-y-auto"
                  >
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-20 whitespace-nowrap">
                          {r.colHistorySlipId}
                        </TableHead>
                        <TableHead>{r.colActiveLoanTitle}</TableHead>
                        <TableHead className="w-24 whitespace-nowrap">
                          {r.colActiveLoanBorrowDate}
                        </TableHead>
                        <TableHead className="w-24 whitespace-nowrap">
                          {r.colActiveLoanDueDate}
                        </TableHead>
                        <TableHead className="w-28 whitespace-nowrap">
                          {r.colHistoryReturnDate}
                        </TableHead>
                        <TableHead className="w-32 text-right whitespace-nowrap">
                          {r.colHistoryFeeTotal}
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {loanHistory.map((item, idx) => {
                        const totalFee = item.late_fine + item.compensation_amount;
                        const isLostOrDamaged =
                          item.return_condition === UI_STRINGS.returnCondition.lost ||
                          item.return_condition === UI_STRINGS.returnCondition.damaged;
                        const isReturned = item.return_date !== null;
                        const isOverdueActive = !isReturned && item.overdue_days > 0;
                        return (
                          <TableRow
                            key={`${item.borrow_slip_id}-${item.copy_id}-${idx}`}
                            className={cn(
                              isReturned &&
                                "bg-slate-50/60 opacity-75 transition-opacity hover:opacity-100",
                              isOverdueActive && "bg-red-50/45"
                            )}
                          >
                            <TableCell className="font-mono text-xs font-medium text-slate-700 tabular-nums whitespace-nowrap">
                              #{item.borrow_slip_id}
                            </TableCell>
                            <TableCell>
                              <div className="font-medium text-slate-900">
                                <span className="font-mono text-xs text-[#2D7A62] tabular-nums">
                                  #{item.copy_id}
                                </span>{" "}
                                {item.title}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                                {item.return_condition === null ? (
                                  <Badge variant={item.overdue_days > 0 ? "danger" : "borrowed"}>
                                    {item.overdue_days > 0
                                      ? r.activeLoanOverdueBadge(
                                          formatIntegerVN(item.overdue_days)
                                        )
                                      : c.borrowCopyBorrowingBadge}
                                  </Badge>
                                ) : (
                                  <Badge variant={isLostOrDamaged ? "danger" : "available"}>
                                    {item.return_condition}
                                  </Badge>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="text-xs text-slate-700 tabular-nums whitespace-nowrap">
                              {formatDateVN(item.borrow_date)}
                            </TableCell>
                            <TableCell className="text-xs text-slate-700 tabular-nums whitespace-nowrap">
                              {formatDateVN(item.due_date)}
                            </TableCell>
                            <TableCell className="text-xs text-slate-700 tabular-nums whitespace-nowrap">
                              {item.return_date ? formatDateVN(item.return_date) : "—"}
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
              )
            ) : null}

            {activeTab === "renewals" && renewalHistory !== null ? (
              renewalHistory.length === 0 ? (
                <p className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 text-xs text-slate-500">
                  {r.renewalHistoryReaderEmpty}
                </p>
              ) : (
                <div className="table-flush overflow-hidden rounded-xl border border-slate-200/90 bg-white">
                  <Table
                    id="tblLichSuGiaHanDocGia"
                    data-testid="tblLichSuGiaHanDocGia"
                    wrapperClassName="max-h-72 overflow-y-auto"
                  >
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-28">{r.colRenewalSlipId}</TableHead>
                        <TableHead>{r.renewalDateLabel}</TableHead>
                        <TableHead>{r.oldExpiryLabel}</TableHead>
                        <TableHead>{r.newExpiryLabel}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {renewalHistory.map((item) => (
                        <TableRow key={item.renewal_slip_id}>
                          <TableCell className="font-mono text-xs font-medium text-slate-700 tabular-nums">
                            #{item.renewal_slip_id}
                          </TableCell>
                          <TableCell className="tabular-nums text-slate-800">
                            {formatDateVN(item.renewal_date)}
                          </TableCell>
                          <TableCell className="tabular-nums text-slate-600">
                            {formatDateVN(item.old_expiry_date)}
                          </TableCell>
                          <TableCell className="font-semibold text-[#2D7A62] tabular-nums">
                            {formatDateVN(item.new_expiry_date)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )
            ) : null}

            {activeTab === "fines" && fineHistory !== null ? (
              fineHistory.length === 0 ? (
                <p className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 text-xs text-slate-500">
                  {r.fineHistoryReaderEmpty}
                </p>
              ) : (
                <div className="table-flush overflow-hidden rounded-xl border border-slate-200/90 bg-white">
                  <Table
                    id="tblLichSuThuPhatDocGia"
                    data-testid="tblLichSuThuPhatDocGia"
                    wrapperClassName="max-h-72 overflow-y-auto"
                  >
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-28">{c.colFineReceiptId}</TableHead>
                        <TableHead>{c.fineDateLabel}</TableHead>
                        <TableHead className="text-right">
                          {c.fineDebtBeforeLabel}
                        </TableHead>
                        <TableHead className="text-right">
                          {c.fineAmountPrintLabel}
                        </TableHead>
                        <TableHead className="text-right">
                          {c.fineRemainingLabel}
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {fineHistory.map((item) => (
                        <TableRow key={item.fine_receipt_id}>
                          <TableCell className="font-mono text-xs font-medium text-slate-700 tabular-nums">
                            #{item.fine_receipt_id}
                          </TableCell>
                          <TableCell className="tabular-nums text-slate-800">
                            {formatDateVN(item.collection_date)}
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums text-slate-700">
                            {formatCurrencyVND(item.debt_before)}
                          </TableCell>
                          <TableCell className="text-right text-xs font-semibold text-[#2D7A62] tabular-nums">
                            {formatCurrencyVND(item.amount_collected)}
                          </TableCell>
                          <TableCell
                            className={
                              item.remaining_debt > 0
                                ? "text-right text-xs font-semibold text-red-700 tabular-nums"
                                : "text-right text-xs text-slate-600 tabular-nums"
                            }
                          >
                            {formatCurrencyVND(item.remaining_debt)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )
            ) : null}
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
