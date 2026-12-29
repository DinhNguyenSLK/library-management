import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Save } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RequiredFieldsLegend } from "@/components/ui/required-legend";
import { UI_STRINGS } from "@/constants/ui-strings";
import type { FlashMessage } from "@/features/auth/context/use-auth";
import {
  catalogQueryKey,
  getCatalogItemApi,
  updateCatalogItemApi,
  type CatalogResource,
} from "@/features/settings/api/settings-api";
import { ApiError } from "@/lib/api-client";
import {
  normalizeCollapsedWhitespace,
  normalizeNfc,
  parsePositiveIntId,
} from "@/lib/validation";

export interface CatalogEditScreenConfig {
  resource: CatalogResource;
  screenCode: "MH21" | "MH24" | "MH27";
  parentRoute: string;
  icon: ReactNode;
  maxLength: number;
  title: string;
  subtitle: string;
  idLabel: string;
  nameLabel: string;
  namePlaceholder: string;
  idControlId: string;
  inputControlId: string;
  notFoundMessage: string;
  goneMessage: string;
  nameInvalidMessage: string;
  updateSuccessMessage: string;
}

/**
 * Reusable Master Catalog Dedicated Edit screen backing MH21, MH24, and MH27.
 */
export function CatalogEditScreen({ config }: { config: CatalogEditScreenConfig }) {
  const { id: rawId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const itemId = parsePositiveIntId(rawId);

  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [originalName, setOriginalName] = useState("");
  const [name, setName] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);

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
    setLoadFailed(false);
    setErrorMessage(null);

    void (async () => {
      try {
        const detail = await getCatalogItemApi(config.resource, itemId);
        if (!active) {
          return;
        }
        const normalizedDetailName = normalizeNfc(detail.name);
        setOriginalName(normalizedDetailName);
        setName(normalizedDetailName);
        setTimeout(() => inputRef.current?.focus(), 0);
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
        setLoadFailed(true);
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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving || isLoading || loadFailed || itemId === null) {
      return;
    }

    const normalized = normalizeCollapsedWhitespace(name);
    if (!normalized || normalized.length > config.maxLength) {
      setErrorMessage(config.nameInvalidMessage);
      return;
    }

    if (normalized === originalName) {
      navigate(config.parentRoute, {
        replace: true,
        state: {
          flash: {
            type: "warning",
            message: UI_STRINGS.catalogs.noChangeMessage,
          } satisfies FlashMessage,
        },
      });
      return;
    }

    setIsSaving(true);
    setErrorMessage(null);

    try {
      await updateCatalogItemApi(config.resource, itemId, normalized);
      await queryClient.invalidateQueries({
        queryKey: catalogQueryKey(config.resource),
      });
      navigate(config.parentRoute, {
        replace: true,
        state: {
          flash: {
            type: "success",
            message: config.updateSuccessMessage,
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
      setErrorMessage(
        err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        icon={config.icon}
        title={config.title}
        subtitle={config.subtitle}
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
        <CardContent className="pt-6">
          {errorMessage ? (
            <Alert
              id="lblThongBao"
              data-testid="lblThongBao"
              variant="error"
              className="mb-5"
            >
              {errorMessage}
            </Alert>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <RequiredFieldsLegend />

            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 px-4 py-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                {config.idLabel}
              </p>
              <p
                id={config.idControlId}
                data-testid={config.idControlId}
                className="tabular-nums text-sm font-semibold text-slate-900"
              >
                {itemId ?? "—"}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor={config.inputControlId} required>
                {config.nameLabel}
              </Label>
              <Input
                ref={inputRef}
                id={config.inputControlId}
                data-testid={config.inputControlId}
                type="text"
                maxLength={config.maxLength + 10}
                placeholder={config.namePlaceholder}
                disabled={isLoading || loadFailed || isSaving}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setErrorMessage(null);
                }}
              />
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-5">
              <Button
                id="butHuy"
                data-testid="butHuy"
                type="button"
                variant="outline"
                disabled={isSaving}
                onClick={() => navigate(config.parentRoute)}
              >
                {UI_STRINGS.common.cancel}
              </Button>
              <Button
                id="butLuu"
                data-testid="butLuu"
                type="submit"
                disabled={isLoading || loadFailed || isSaving}
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isSaving ? UI_STRINGS.common.saving : UI_STRINGS.common.save}
                </span>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
