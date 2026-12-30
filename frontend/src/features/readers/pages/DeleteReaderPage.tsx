import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Trash2, UserX } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { UI_STRINGS } from "@/constants/ui-strings";
import type { FlashMessage } from "@/features/auth/context/use-auth";
import {
  deleteReaderApi,
  getReaderDetailApi,
  READERS_QUERY_KEY,
  type ReaderDetail,
  type ReaderTransactionCounts,
} from "@/features/readers/api/readers-api";
import { ApiError } from "@/lib/api-client";
import {
  formatCurrencyVND,
  formatDateVN,
  formatIntegerVN,
} from "@/lib/formatters";
import { parsePositiveIntId } from "@/lib/validation";

function parseTransactionCounts(raw: unknown): ReaderTransactionCounts | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.renewals === "number" &&
    typeof obj.borrows === "number" &&
    typeof obj.returns === "number" &&
    typeof obj.fines === "number"
  ) {
    return {
      renewals: obj.renewals,
      borrows: obj.borrows,
      returns: obj.returns,
      fines: obj.fines,
    };
  }
  return null;
}

/**
 * MH07 — Delete Reader ("Màn hình Xóa độc giả", `ON DELETE RESTRICT`, Tables 5.14–5.15).
 */
export function DeleteReaderPage() {
  const { id: rawId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const readerId = parsePositiveIntId(rawId);
  const r = UI_STRINGS.readers;

  const [isLoading, setIsLoading] = useState(true);
  const [detail, setDetail] = useState<ReaderDetail | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (readerId === null) {
      navigate("/readers", {
        replace: true,
        state: {
          flash: {
            type: "error",
            message: UI_STRINGS.common.invalidId,
          } satisfies FlashMessage,
        },
      });
      return;
    }

    let active = true;
    setIsLoading(true);
    setErrorMessage(null);

    void (async () => {
      try {
        const fetched = await getReaderDetailApi(readerId);
        if (!active) {
          return;
        }
        setDetail(fetched);
      } catch (err) {
        if (!active) {
          return;
        }
        if (err instanceof ApiError && err.status === 404) {
          navigate("/readers", {
            replace: true,
            state: {
              flash: {
                type: "error",
                message: r.notFoundMessage,
              } satisfies FlashMessage,
            },
          });
          return;
        }
        setErrorMessage(
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError
        );
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [navigate, r.notFoundMessage, readerId]);

  const canDelete = !isLoading && detail !== null && detail.can_delete;

  async function handleConfirmDelete() {
    if (!canDelete || isDeleting || readerId === null) {
      return;
    }

    setIsDeleting(true);
    setErrorMessage(null);

    try {
      const response = await deleteReaderApi(readerId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: READERS_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: ["dashboard", "summary"] }),
      ]);
      navigate("/readers", {
        replace: true,
        state: {
          flash: {
            type: "success",
            message: response.message || r.deleteSuccessMessage,
          } satisfies FlashMessage,
        },
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: READERS_QUERY_KEY }),
          queryClient.invalidateQueries({ queryKey: ["dashboard", "summary"] }),
        ]);
        navigate("/readers", {
          replace: true,
          state: {
            flash: {
              type: "error",
              message: r.goneMessage,
            } satisfies FlashMessage,
          },
        });
        return;
      }
      if (err instanceof ApiError && err.status === 409) {
        const serverCounts = parseTransactionCounts(err.details.transaction_counts);
        setDetail((prev) =>
          prev
            ? {
                ...prev,
                can_delete: false,
                transaction_counts: serverCounts ?? prev.transaction_counts,
              }
            : prev
        );
        setErrorMessage(err.message);
        return;
      }
      setErrorMessage(
        err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError
      );
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        icon={<UserX className="h-5 w-5" aria-hidden="true" />}
        title={r.deleteTitle}
        subtitle={r.deleteSubtitle}
        tone="danger"
        actions={
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate("/readers")}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{UI_STRINGS.common.back}</span>
          </Button>
        }
      />

      <Card>
        <CardContent className="space-y-5 pt-6">
          {errorMessage ? (
            <Alert id="lblThongBao" data-testid="lblThongBao" variant="error">
              {errorMessage}
            </Alert>
          ) : null}

          {/* Reader Summary */}
          <dl className="grid grid-cols-1 gap-3.5 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {r.readerIdLabel}
              </dt>
              <dd
                id="lblMaDocGia"
                data-testid="lblMaDocGia"
                className="mt-1 text-sm font-semibold text-slate-900 tabular-nums"
              >
                {isLoading ? "—" : (detail?.id ?? "—")}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {r.fullNameLabel}
              </dt>
              <dd
                id="lblHoTen"
                data-testid="lblHoTen"
                className="mt-1 text-sm font-semibold text-slate-900"
              >
                {isLoading ? "—" : (detail?.full_name ?? "—")}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {r.readerTypeLabel}
              </dt>
              <dd
                id="lblLoaiDocGia"
                data-testid="lblLoaiDocGia"
                className="mt-1 text-sm font-semibold text-slate-900"
              >
                {isLoading ? "—" : (detail?.reader_type_name ?? "—")}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {r.cardExpiryDateLabel}
              </dt>
              <dd
                id="lblNgayHetHan"
                data-testid="lblNgayHetHan"
                className="mt-1 text-sm font-semibold text-slate-900 tabular-nums"
              >
                {isLoading || !detail ? "—" : formatDateVN(detail.card_expiry_date)}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {r.totalDebtLabel}
              </dt>
              <dd
                id="lblTongNo"
                data-testid="lblTongNo"
                className="mt-1 text-sm font-semibold text-slate-900 tabular-nums"
              >
                {isLoading || !detail ? "—" : formatCurrencyVND(detail.total_debt)}
              </dd>
            </div>
          </dl>

          {/* Transaction Reference Breakdown — aligned bottom baselines */}
          {detail ? (
            <dl className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200/85 bg-white p-4 sm:grid-cols-4">
              <div className="flex flex-col justify-between gap-2">
                <dt className="text-[11px] font-medium leading-snug text-slate-500">
                  {r.txRenewalsLabel}
                </dt>
                <dd className="text-base font-semibold tabular-nums text-slate-900">
                  {formatIntegerVN(detail.transaction_counts.renewals)}
                </dd>
              </div>
              <div className="flex flex-col justify-between gap-2">
                <dt className="text-[11px] font-medium leading-snug text-slate-500">
                  {r.txBorrowsLabel}
                </dt>
                <dd className="text-base font-semibold tabular-nums text-slate-900">
                  {formatIntegerVN(detail.transaction_counts.borrows)}
                </dd>
              </div>
              <div className="flex flex-col justify-between gap-2">
                <dt className="text-[11px] font-medium leading-snug text-slate-500">
                  {r.txReturnsLabel}
                </dt>
                <dd className="text-base font-semibold tabular-nums text-slate-900">
                  {formatIntegerVN(detail.transaction_counts.returns)}
                </dd>
              </div>
              <div className="flex flex-col justify-between gap-2">
                <dt className="text-[11px] font-medium leading-snug text-slate-500">
                  {r.txFinesLabel}
                </dt>
                <dd className="text-base font-semibold tabular-nums text-slate-900">
                  {formatIntegerVN(detail.transaction_counts.fines)}
                </dd>
              </div>
            </dl>
          ) : null}

          {detail ? (
            <Alert
              id="lblCanhBaoXoa"
              data-testid="lblCanhBaoXoa"
              variant={detail.can_delete ? "warning" : "error"}
            >
              {detail.can_delete ? r.deleteWarningPermanent : r.deleteBlockedMessage}
            </Alert>
          ) : null}

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-5">
            <Button
              id="butHuy"
              data-testid="butHuy"
              type="button"
              variant="outline"
              disabled={isDeleting}
              onClick={() => navigate("/readers")}
            >
              {UI_STRINGS.common.cancel}
            </Button>
            <Button
              id="butXacNhanXoa"
              data-testid="butXacNhanXoa"
              type="button"
              variant="destructive"
              disabled={!canDelete || isDeleting}
              title={!canDelete && !isDeleting ? r.deleteBlockedMessage : undefined}
              onClick={() => void handleConfirmDelete()}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>
                {isDeleting
                  ? UI_STRINGS.common.deleting
                  : UI_STRINGS.common.confirmDelete}
              </span>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
