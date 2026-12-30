import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ShieldPlus } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RequiredFieldsLegend } from "@/components/ui/required-legend";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  createGroupApi,
  FUNCTIONS_QUERY_KEY,
  GROUPS_QUERY_KEY,
  listFunctionsApi,
} from "@/features/admin/api/admin-api";
import { GroupPermissionSelector } from "@/features/admin/components/GroupPermissionSelector";
import type { FlashMessage } from "@/features/auth/context/use-auth";
import { ApiError } from "@/lib/api-client";
import { normalizeCollapsedWhitespace } from "@/lib/validation";

/**
 * MH34 — Add User Group ("Màn hình Thêm mới nhóm người dùng", Tables 5.68–5.69).
 */
export function CreateGroupPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [name, setName] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const nameRef = useRef<HTMLInputElement>(null);

  const functionsQuery = useQuery({
    queryKey: FUNCTIONS_QUERY_KEY,
    queryFn: listFunctionsApi,
    retry: false,
  });

  const functions = useMemo(
    () => functionsQuery.data?.items ?? [],
    [functionsQuery.data?.items]
  );

  const functionsLoadError = functionsQuery.isError
    ? functionsQuery.error instanceof ApiError
      ? functionsQuery.error.message
      : UI_STRINGS.errors.unexpectedError
    : null;

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  const s = UI_STRINGS.groups;

  function handleTogglePermission(functionId: number) {
    setErrorMessage(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(functionId)) {
        next.delete(functionId);
      } else {
        next.add(functionId);
      }
      return next;
    });
  }

  function handleSelectAll() {
    setErrorMessage(null);
    setSelectedIds(new Set(functions.map((fn) => fn.id)));
  }

  function handleDeselectAll() {
    setErrorMessage(null);
    setSelectedIds(new Set());
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    const normalized = normalizeCollapsedWhitespace(name);
    if (!normalized || normalized.length > 50) {
      setErrorMessage(s.nameInvalid);
      nameRef.current?.focus();
      return;
    }

    const validIdSet = new Set(functions.map((fn) => fn.id));
    const permissionIds = Array.from(selectedIds)
      .filter((id) => validIdSet.has(id))
      .sort((a, b) => a - b);

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      await createGroupApi(normalized, permissionIds);
      await queryClient.invalidateQueries({ queryKey: GROUPS_QUERY_KEY });
      navigate("/admin/groups", {
        replace: true,
        state: {
          flash: {
            type: "success",
            message: s.createSuccess,
          } satisfies FlashMessage,
        },
      });
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        icon={<ShieldPlus className="h-5 w-5" aria-hidden="true" />}
        title={s.createTitle}
        subtitle={s.createSubtitle}
        actions={
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate("/admin/groups")}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{UI_STRINGS.common.back}</span>
          </Button>
        }
      />

      <Card>
        <CardContent className="space-y-5 pt-6">
          <Alert id="lblGhiChuQuyen" data-testid="lblGhiChuQuyen" variant="info">
            {s.zeroPermsNotice}
          </Alert>

          {errorMessage ? (
            <Alert id="lblThongBao" data-testid="lblThongBao" variant="error">
              {errorMessage}
            </Alert>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <RequiredFieldsLegend />

            <div className="space-y-2">
              <Label htmlFor="txtTenNhom" required>{s.groupNameLabel}</Label>
              <Input
                ref={nameRef}
                id="txtTenNhom"
                data-testid="txtTenNhom"
                type="text"
                maxLength={60}
                placeholder={s.groupNamePlaceholder}
                disabled={isSubmitting}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setErrorMessage(null);
                }}
              />
            </div>

            <div className="border-t border-slate-100 pt-5">
              <GroupPermissionSelector
                title={s.initialPermissionsTitle}
                functions={functions}
                selectedIds={selectedIds}
                isLoading={functionsQuery.isLoading}
                disabled={isSubmitting}
                loadError={functionsLoadError}
                isRetrying={functionsQuery.isFetching}
                onRetryLoad={() => void functionsQuery.refetch()}
                onToggle={handleTogglePermission}
                onSelectAll={handleSelectAll}
                onDeselectAll={handleDeselectAll}
              />
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-5">
              <Button
                id="butHuy"
                data-testid="butHuy"
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => navigate("/admin/groups")}
              >
                {UI_STRINGS.common.cancel}
              </Button>
              <Button
                id="butTaoNhom"
                data-testid="butTaoNhom"
                type="submit"
                disabled={isSubmitting}
              >
                {isSubmitting ? s.creatingButton : s.createButton}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
