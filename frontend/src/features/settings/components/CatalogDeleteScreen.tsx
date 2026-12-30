import { useEffect, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { UI_STRINGS } from "@/constants/ui-strings";
import type { FlashMessage } from "@/features/auth/context/use-auth";
import {
  catalogQueryKey,
  deleteCatalogItemApi,
  getCatalogItemApi,
  type CatalogItemDetail,
  type CatalogResource,
} from "@/features/settings/api/settings-api";
import { ApiError } from "@/lib/api-client";
import { formatIntegerVN } from "@/lib/formatters";
import { parsePositiveIntId } from "@/lib/validation";

export interface CatalogDeleteScreenConfig {
  resource: CatalogResource;
  screenCode: "MH22" | "MH25" | "MH28";
  parentRoute: string;
  icon: ReactNode;
  title: string;
  subtitle: string;
  idLabel: string;
  nameLabel: string;
  refCountLabel: string;
  idControlId: string;
  nameControlId: string;
  refCountControlId: string;
  notFoundMessage: string;
  goneMessage: string;
  blockedMessage: string;
  warningMessage: string;
  deleteSuccessMessage: string;
}

/**
 * Reusable Master Catalog Dedicated Delete screen (`ON DELETE RESTRICT`) backing MH22, MH25, MH28.
 */
export function CatalogDeleteScreen({ config }: { config: CatalogDeleteScreenConfig }) {
  const { id: rawId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const itemId = parsePositiveIntId(rawId);

  const [isLoading, setIsLoading] = useState(true);
  const [detail, setDetail] = useState<CatalogItemDetail | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (itemId === null) {
      navigate(config.parentRoute, {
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
        const fetched = await getCatalogItemApi(config.resource, itemId);
        if (!active) {
          return;
        }
        setDetail(fetched);
      } catch (err) {
        if (!active) {
          return;
        }
        if (err instanceof ApiError && err.status === 404) {
          navigate(config.parentRoute, {
            replace: true,
            state: {
              flash: {
                type: "error",
                message: config.notFoundMessage,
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
  }, [config.notFoundMessage, config.parentRoute, config.resource, itemId, navigate]);

  const canDelete = !isLoading && detail !== null && detail.reference_count === 0;

  async function handleConfirmDelete() {
    if (!canDelete || isDeleting || itemId === null) {
      return;
    }

    setIsDeleting(true);
    setErrorMessage(null);

    try {
      const response = await deleteCatalogItemApi(config.resource, itemId);
      await queryClient.invalidateQueries({
        queryKey: catalogQueryKey(config.resource),
      });
      navigate(config.parentRoute, {
        replace: true,
        state: {
          flash: {
            type: "success",
            message: response.message || config.deleteSuccessMessage,
          } satisfies FlashMessage,
        },
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        await queryClient.invalidateQueries({
          queryKey: catalogQueryKey(config.resource),
        });
        navigate(config.parentRoute, {
          replace: true,
          state: {
            flash: {
              type: "error",
              message: config.goneMessage,
            } satisfies FlashMessage,
          },
        });
        return;
      }
      if (err instanceof ApiError && err.status === 409) {
        const serverRefCount =
          typeof err.details.reference_count === "number"
            ? err.details.reference_count
            : 1;
        setDetail((prev) =>
          prev ? { ...prev, reference_count: Math.max(1, serverRefCount) } : prev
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
        icon={config.icon}
        title={config.title}
        subtitle={config.subtitle}
        tone="danger"
        actions={
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate(config.parentRoute)}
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

          <dl className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4 sm:grid-cols-3">
            <div className="flex flex-col justify-between gap-2">
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {config.idLabel}
              </dt>
              <dd
                id={config.idControlId}
                data-testid={config.idControlId}
                className="tabular-nums text-sm font-semibold text-slate-900"
              >
                {isLoading ? "—" : (detail?.id ?? "—")}
              </dd>
            </div>
            <div className="flex flex-col justify-between gap-2">
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {config.nameLabel}
              </dt>
              <dd
                id={config.nameControlId}
                data-testid={config.nameControlId}
                className="text-sm font-semibold text-slate-900"
              >
                {isLoading ? "—" : (detail?.name ?? "—")}
              </dd>
            </div>
            <div className="flex flex-col justify-between gap-2">
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {config.refCountLabel}
              </dt>
              <dd
                id={config.refCountControlId}
                data-testid={config.refCountControlId}
                className="tabular-nums text-sm font-semibold text-slate-900"
              >
                {isLoading || detail === null
                  ? "—"
                  : formatIntegerVN(detail.reference_count)}
              </dd>
            </div>
          </dl>

          {detail ? (
            <Alert
              id="lblCanhBaoXoa"
              data-testid="lblCanhBaoXoa"
              variant={detail.reference_count > 0 ? "error" : "warning"}
            >
              {detail.reference_count > 0
                ? config.blockedMessage
                : config.warningMessage}
            </Alert>
          ) : null}

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-5">
            <Button
              id="butHuy"
              data-testid="butHuy"
              type="button"
              variant="outline"
              disabled={isDeleting}
              onClick={() => navigate(config.parentRoute)}
            >
              {UI_STRINGS.common.cancel}
            </Button>
            <Button
              id="butXacNhanXoa"
              data-testid="butXacNhanXoa"
              type="button"
              variant="destructive"
              disabled={!canDelete || isDeleting}
              title={!canDelete && !isDeleting ? config.blockedMessage : undefined}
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
