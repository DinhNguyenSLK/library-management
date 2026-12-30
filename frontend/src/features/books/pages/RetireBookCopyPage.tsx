import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Ban } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FUNCTION_IDS } from "@/constants/permissions";
import { UI_STRINGS } from "@/constants/ui-strings";
import type { FlashMessage } from "@/features/auth/context/use-auth";
import { useAuth } from "@/features/auth/context/use-auth";
import {
  BOOK_COPIES_QUERY_KEY,
  getBookCopyDetailApi,
  retireBookCopyApi,
  type BookCopyDetail,
  type BookCopyStatus,
} from "@/features/books/api/books-api";
import { ApiError } from "@/lib/api-client";
import { formatCurrencyVND, formatDateVN } from "@/lib/formatters";
import { parsePositiveIntId } from "@/lib/validation";

function isBookCopyStatus(val: unknown): val is BookCopyStatus {
  return (
    val === UI_STRINGS.bookCopyStatus.available ||
    val === UI_STRINGS.bookCopyStatus.borrowed ||
    val === UI_STRINGS.bookCopyStatus.retired
  );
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
 * MH10 — Retire Damaged Book in Stock ("Màn hình Ghi nhận sách ngừng lưu hành trong kho",
 * "QĐ9" without `PHIEUXULY`, Tables 5.20–5.21).
 */
export function RetireBookCopyPage() {
  const { copyId: rawCopyId } = useParams<{ copyId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();

  const canSearchBooks = hasPermission(FUNCTION_IDS.SEARCH_BOOKS);
  const backTarget = canSearchBooks ? "/books" : "/";
  const copyId = parsePositiveIntId(rawCopyId);
  const b = UI_STRINGS.books;

  const [isLoading, setIsLoading] = useState(true);
  const [detail, setDetail] = useState<BookCopyDetail | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (copyId === null) {
      navigate(backTarget, {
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
        const fetched = await getBookCopyDetailApi(copyId);
        if (!active) {
          return;
        }
        setDetail(fetched);
      } catch (err) {
        if (!active) {
          return;
        }
        if (err instanceof ApiError && err.status === 404) {
          navigate(backTarget, {
            replace: true,
            state: {
              flash: {
                type: "error",
                message: b.copyNotFoundMessage,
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
  }, [b.copyNotFoundMessage, backTarget, copyId, navigate]);

  const canRetire =
    !isLoading &&
    detail !== null &&
    detail.status === UI_STRINGS.bookCopyStatus.available;

  async function handleConfirmRetire() {
    if (!canRetire || isSubmitting || copyId === null) {
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await retireBookCopyApi(copyId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: BOOK_COPIES_QUERY_KEY }),
        queryClient.invalidateQueries({ queryKey: ["dashboard", "summary"] }),
      ]);
      navigate(backTarget, {
        replace: true,
        state: {
          flash: {
            type: "success",
            message: response.message || b.retireSuccessMessage,
          } satisfies FlashMessage,
        },
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: BOOK_COPIES_QUERY_KEY }),
          queryClient.invalidateQueries({ queryKey: ["dashboard", "summary"] }),
        ]);
        navigate(backTarget, {
          replace: true,
          state: {
            flash: {
              type: "error",
              message: b.copyGoneMessage,
            } satisfies FlashMessage,
          },
        });
        return;
      }
      if (err instanceof ApiError && err.status === 409) {
        const latestStatus = err.details.status;
        if (isBookCopyStatus(latestStatus)) {
          setDetail((prev) => (prev ? { ...prev, status: latestStatus } : prev));
        }
        setErrorMessage(err.message);
        return;
      }
      setErrorMessage(
        err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  const warningAlert =
    detail === null
      ? null
      : detail.status === UI_STRINGS.bookCopyStatus.available
        ? { variant: "warning" as const, text: b.retireWarningAllowed }
        : detail.status === UI_STRINGS.bookCopyStatus.borrowed
          ? { variant: "error" as const, text: b.retireBlockedBorrowed }
          : { variant: "error" as const, text: b.retireBlockedAlreadyRetired };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        icon={<Ban className="h-5 w-5" aria-hidden="true" />}
        title={b.retireTitle}
        subtitle={b.retireSubtitle}
        tone="warning"
        actions={
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate(backTarget)}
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

          {/* Copy Metadata Summary (Table 5.20 #1–#5) */}
          <dl className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4 sm:grid-cols-2">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {b.copyIdLabel}
              </dt>
              <dd
                id="lblMaCuonSach"
                data-testid="lblMaCuonSach"
                className="mt-1 text-base font-bold text-slate-900 tabular-nums"
              >
                {isLoading ? "—" : (detail?.copy_id ?? "—")}
              </dd>
            </div>

            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {b.currentStatusLabel}
              </dt>
              <dd
                id="lblTinhTrangHienTai"
                data-testid="lblTinhTrangHienTai"
                className="mt-1"
              >
                {isLoading || !detail ? (
                  <span className="text-sm text-slate-500">—</span>
                ) : (
                  <Badge variant={getStatusBadgeVariant(detail.status)}>
                    {detail.status}
                  </Badge>
                )}
              </dd>
            </div>

            <div className="sm:col-span-2">
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {b.titleNameLabel}
              </dt>
              <dd
                id="lblTenDauSach"
                data-testid="lblTenDauSach"
                className="mt-1 text-sm font-semibold text-slate-900"
              >
                {isLoading ? "—" : (detail?.title ?? "—")}
              </dd>
            </div>

            <div className="sm:col-span-2">
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {b.genreAndAuthorsLabel}
              </dt>
              <dd
                id="lblTheLoaiTacGia"
                data-testid="lblTheLoaiTacGia"
                className="mt-1 text-sm text-slate-800"
              >
                {isLoading || !detail
                  ? "—"
                  : `${detail.genre_name} · ${detail.authors.join(", ")}`}
              </dd>
            </div>

            <div className="sm:col-span-2">
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {b.editionInfoLabel}
              </dt>
              <dd
                id="lblThongTinAnBan"
                data-testid="lblThongTinAnBan"
                className="mt-2 text-sm text-slate-800 tabular-nums"
              >
                {isLoading || !detail ? (
                  "—"
                ) : (
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border border-slate-200/75 bg-white px-3.5 py-2.5 sm:grid-cols-4">
                    <div>
                      <span className="block text-[11px] text-slate-500">
                        {b.publisherShortLabel}
                      </span>
                      <span className="font-medium text-slate-900">
                        {detail.publisher}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-slate-500">
                        {b.publishYearShortLabel}
                      </span>
                      <span className="font-medium text-slate-900">
                        {detail.publish_year}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-slate-500">
                        {b.priceShortLabel}
                      </span>
                      <span className="font-medium text-slate-900">
                        {formatCurrencyVND(detail.price)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-slate-500">
                        {b.receiptDateShortLabel}
                      </span>
                      <span className="font-medium text-slate-900">
                        {formatDateVN(detail.receipt_date)}
                      </span>
                    </div>
                  </div>
                )}
              </dd>
            </div>
          </dl>

          {warningAlert ? (
            <Alert
              id="lblCanhBaoNgung"
              data-testid="lblCanhBaoNgung"
              variant={warningAlert.variant}
            >
              {warningAlert.text}
            </Alert>
          ) : null}

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-5">
            <Button
              id="butHuy"
              data-testid="butHuy"
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => navigate(backTarget)}
            >
              {UI_STRINGS.common.cancel}
            </Button>
            <Button
              id="butXacNhanNgung"
              data-testid="butXacNhanNgung"
              type="button"
              variant="destructive"
              disabled={!canRetire || isSubmitting}
              title={!canRetire && !isSubmitting ? warningAlert?.text : undefined}
              onClick={() => void handleConfirmRetire()}
            >
              <Ban className="h-4 w-4" aria-hidden="true" />
              <span>
                {isSubmitting ? b.retiringButton : b.confirmRetireButton}
              </span>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
