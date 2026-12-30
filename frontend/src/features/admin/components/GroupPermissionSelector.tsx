import { CheckSquare, Lock, RotateCcw, Square } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { UI_STRINGS } from "@/constants/ui-strings";
import type { SystemFunctionItem } from "@/features/admin/api/admin-api";

interface GroupPermissionSelectorProps {
  functions: readonly SystemFunctionItem[];
  selectedIds: ReadonlySet<number>;
  lockedIds?: ReadonlySet<number>;
  title?: string;
  isLoading: boolean;
  disabled: boolean;
  loadError?: string | null;
  isRetrying?: boolean;
  onRetryLoad?: () => void;
  onToggle: (functionId: number) => void;
  onSelectAll: () => void;
  onDeselectAll: () => void;
}

/**
 * Reusable 12-function RBAC checkbox selector shared across MH34 (Create Group) and MH35 (Assign Permissions).
 */
export function GroupPermissionSelector({
  functions,
  selectedIds,
  lockedIds,
  title,
  isLoading,
  disabled,
  loadError,
  isRetrying = false,
  onRetryLoad,
  onToggle,
  onSelectAll,
  onDeselectAll,
}: GroupPermissionSelectorProps) {
  const s = UI_STRINGS.groups;
  const bulkDisabled = disabled || isLoading || functions.length === 0;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-slate-800">
          {title ?? s.permissionsTitle} ({selectedIds.size}/{functions.length || 12})
        </p>
        <div className="flex items-center gap-2">
          <Button
            id="butChonTatCa"
            data-testid="butChonTatCa"
            type="button"
            size="sm"
            variant="outline"
            disabled={bulkDisabled}
            onClick={onSelectAll}
          >
            <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{s.selectAllButton}</span>
          </Button>
          <Button
            id="butBoChonTatCa"
            data-testid="butBoChonTatCa"
            type="button"
            size="sm"
            variant="outline"
            disabled={bulkDisabled}
            onClick={onDeselectAll}
          >
            <Square className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{s.deselectAllButton}</span>
          </Button>
        </div>
      </div>

      {loadError ? (
        <Alert
          id="lblLoiTaiChucNang"
          data-testid="lblLoiTaiChucNang"
          variant="warning"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="font-medium">{loadError}</p>
              <p className="text-xs opacity-90">{s.functionsLoadFallbackNote}</p>
            </div>
            {onRetryLoad ? (
              <Button
                id="butThuTaiLaiChucNang"
                data-testid="butThuTaiLaiChucNang"
                type="button"
                size="sm"
                variant="outline"
                disabled={disabled || isRetrying}
                onClick={onRetryLoad}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{s.retryLoadFunctionsButton}</span>
              </Button>
            ) : null}
          </div>
        </Alert>
      ) : null}

      <div
        id="chkChucNang"
        data-testid="chkChucNang"
        className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
      >
        {isLoading ? (
          <p className="col-span-full py-6 text-center text-sm text-slate-500">
            {UI_STRINGS.app.loading}
          </p>
        ) : functions.length === 0 ? (
          <p className="col-span-full py-4 text-center text-sm text-slate-500">
            {UI_STRINGS.common.emptyList}
          </p>
        ) : (
          functions.map((fn) => {
            const isLockedItem = Boolean(lockedIds?.has(fn.id));
            const checked = selectedIds.has(fn.id);
            return (
              <label
                key={fn.id}
                htmlFor={`chkChucNang-${fn.id}`}
                className={`flex items-start gap-3 rounded-xl border p-3.5 transition-all ${
                  checked
                    ? "border-[#2D7A62]/45 bg-[#ECF6F2]/55"
                    : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70"
                } ${isLockedItem || disabled ? "cursor-not-allowed opacity-85" : "cursor-pointer"}`}
              >
                <Checkbox
                  id={`chkChucNang-${fn.id}`}
                  data-testid={`chkChucNang-${fn.id}`}
                  checked={checked}
                  disabled={disabled || isLockedItem}
                  className="mt-0.5 shrink-0"
                  onChange={() => onToggle(fn.id)}
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex min-w-[32px] shrink-0 justify-center rounded-md border border-slate-200/90 bg-white px-1.5 py-0.5 tabular-nums font-mono text-[11px] font-semibold text-slate-600">
                      #{fn.id}
                    </span>
                    <span className="text-sm font-medium text-slate-900">
                      {fn.name}
                    </span>
                  </div>
                  {isLockedItem ? (
                    <Badge variant="default" className="gap-1">
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      <span>{s.yc12LockedBadge}</span>
                    </Badge>
                  ) : null}
                </div>
              </label>
            );
          })
        )}
      </div>
    </div>
  );
}
