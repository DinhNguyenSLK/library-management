import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  createDamageLevelApi,
  DAMAGE_LEVELS_QUERY_KEY,
  deleteDamageLevelApi,
  listDamageLevelsApi,
  updateDamageLevelApi,
  type DamageLevel,
} from "@/features/settings/api/settings-api";
import { ApiError } from "@/lib/api-client";
import { formatCompensationRatePercent } from "@/lib/formatters";
import {
  normalizeCollapsedWhitespace,
  parseStrictNonNegativeInt,
  preventNonIntegerKeyDown,
} from "@/lib/validation";

interface DamageLevelsSectionProps {
  compensationEnabled: boolean;
}

function parseDamagePercentInput(raw: string): number | null {
  const parsed = parseStrictNonNegativeInt(raw);
  if (parsed === null || parsed < 1 || parsed > 100) {
    return null;
  }
  return parsed;
}

function parseCompPercentToRatio(raw: string): number | null {
  const parsed = parseStrictNonNegativeInt(raw);
  if (parsed === null || parsed < 0 || parsed > 99999) {
    return null;
  }
  return Math.round(parsed) / 100;
}

function ratioToPercentString(ratio: number): string {
  return String(Math.round(ratio * 100));
}

/**
 * Dynamic damage percentage -> compensation tier manager embedded in MH19.
 */
export function DamageLevelsSection({
  compensationEnabled,
}: DamageLevelsSectionProps) {
  const queryClient = useQueryClient();
  const s = UI_STRINGS.settingsParams;

  const damageQuery = useQuery({
    queryKey: DAMAGE_LEVELS_QUERY_KEY,
    queryFn: async () => (await listDamageLevelsApi()) ?? { items: [] },
    retry: false,
  });

  const [newDamageRate, setNewDamageRate] = useState("");
  const [newCompPercent, setNewCompPercent] = useState("");
  const [newRetiresBook, setNewRetiresBook] = useState(false);
  const [newDesc, setNewDesc] = useState("");
  const [isAdding, setIsAdding] = useState(false);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDamageRate, setEditDamageRate] = useState("");
  const [editCompPercent, setEditCompPercent] = useState("");
  const [editRetiresBook, setEditRetiresBook] = useState(true);
  const [editDesc, setEditDesc] = useState("");
  const [busyRowId, setBusyRowId] = useState<number | null>(null);

  const [banner, setBanner] = useState<{
    variant: "success" | "error";
    message: string;
  } | null>(null);

  const effectiveBanner = banner
    ? banner
    : damageQuery.isError
      ? {
          variant: "error" as const,
          message:
            damageQuery.error instanceof ApiError
              ? damageQuery.error.message
              : UI_STRINGS.errors.unexpectedError,
        }
      : null;

  const items = damageQuery.data?.items ?? [];

  async function handleAdd() {
    if (isAdding) {
      return;
    }
    const damageRate = parseDamagePercentInput(newDamageRate);
    if (damageRate === null) {
      setBanner({ variant: "error", message: s.damageRateInvalid });
      return;
    }
    const compRatio = parseCompPercentToRatio(newCompPercent);
    if (compRatio === null) {
      setBanner({ variant: "error", message: s.damageCompPercentInvalid });
      return;
    }
    const description = normalizeCollapsedWhitespace(newDesc);

    setIsAdding(true);
    setBanner(null);
    try {
      const created = await createDamageLevelApi({
        damage_rate: damageRate,
        compensation_rate: compRatio,
        retires_book: newRetiresBook,
        description,
      });
      setNewDamageRate("");
      setNewCompPercent("");
      setNewRetiresBook(false);
      setNewDesc("");
      setBanner({
        variant: "success",
        message: s.damageAddSuccess(
          created.damage_rate,
          formatCompensationRatePercent(created.compensation_rate)
        ),
      });
      await queryClient.invalidateQueries({ queryKey: DAMAGE_LEVELS_QUERY_KEY });
    } catch (err) {
      setBanner({
        variant: "error",
        message:
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
      });
    } finally {
      setIsAdding(false);
    }
  }

  function startEdit(item: DamageLevel) {
    setEditingId(item.id);
    setEditDamageRate(String(item.damage_rate));
    setEditCompPercent(ratioToPercentString(item.compensation_rate));
    setEditRetiresBook(item.retires_book ?? true);
    setEditDesc(item.description);
    setBanner(null);
  }

  function cancelEdit() {
    setEditingId(null);
    setBanner(null);
  }

  async function handleSaveEdit(levelId: number) {
    if (busyRowId !== null) {
      return;
    }
    const damageRate = parseDamagePercentInput(editDamageRate);
    if (damageRate === null) {
      setBanner({ variant: "error", message: s.damageRateInvalid });
      return;
    }
    const compRatio = parseCompPercentToRatio(editCompPercent);
    if (compRatio === null) {
      setBanner({ variant: "error", message: s.damageCompPercentInvalid });
      return;
    }
    const description = normalizeCollapsedWhitespace(editDesc);

    setBusyRowId(levelId);
    setBanner(null);
    try {
      const updated = await updateDamageLevelApi(levelId, {
        damage_rate: damageRate,
        compensation_rate: compRatio,
        retires_book: editRetiresBook,
        description,
      });
      setEditingId(null);
      setBanner({
        variant: "success",
        message: s.damageUpdateSuccess(
          updated.damage_rate,
          formatCompensationRatePercent(updated.compensation_rate)
        ),
      });
      await queryClient.invalidateQueries({ queryKey: DAMAGE_LEVELS_QUERY_KEY });
    } catch (err) {
      setBanner({
        variant: "error",
        message:
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
      });
    } finally {
      setBusyRowId(null);
    }
  }

  async function handleDelete(levelId: number) {
    if (busyRowId !== null) {
      return;
    }
    setBusyRowId(levelId);
    setBanner(null);
    try {
      const res = await deleteDamageLevelApi(levelId);
      if (editingId === levelId) {
        setEditingId(null);
      }
      setBanner({ variant: "success", message: res.message || s.damageDeleteSuccess });
      await queryClient.invalidateQueries({ queryKey: DAMAGE_LEVELS_QUERY_KEY });
    } catch (err) {
      setBanner({
        variant: "error",
        message:
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
      });
    } finally {
      setBusyRowId(null);
    }
  }

  return (
    <Card className={compensationEnabled ? undefined : "border-slate-200/80 opacity-90"}>
      <CardHeader className="flex flex-col gap-2 border-b border-slate-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="text-base">{s.damageTableTitle}</CardTitle>
          <p className="mt-0.5 text-xs text-slate-500">{s.damageTableSubtitle}</p>
        </div>
        <Badge variant={compensationEnabled ? "available" : "secondary"}>
          {compensationEnabled ? s.policyActiveBadge : s.policyInactiveBadge}
        </Badge>
      </CardHeader>

      <CardContent className="space-y-4 pt-4">
        {effectiveBanner ? (
          <Alert
            id="lblThongBaoMucHuHong"
            data-testid="lblThongBaoMucHuHong"
            variant={effectiveBanner.variant}
          >
            {effectiveBanner.message}
          </Alert>
        ) : null}

        {/* Inline Add Form */}
        <div className="space-y-3 rounded-xl border border-slate-200/85 bg-slate-50/70 p-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
            <div className="space-y-1.5 sm:col-span-3">
              <Label htmlFor="txtTiLeHuHongMoi" required>
                {s.damageRateCol}
              </Label>
              <Input
                id="txtTiLeHuHongMoi"
                data-testid="txtTiLeHuHongMoi"
                type="text"
                inputMode="numeric"
                className="bg-white tabular-nums"
                placeholder={s.damageRatePlaceholder}
                disabled={isAdding}
                value={newDamageRate}
                onKeyDown={(e) => preventNonIntegerKeyDown(e)}
                onChange={(e) => {
                  setNewDamageRate(e.target.value);
                  setBanner(null);
                }}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-3">
              <Label htmlFor="txtTiLeBoiThuongMoi" required>
                {s.damageCompRateCol}
              </Label>
              <Input
                id="txtTiLeBoiThuongMoi"
                data-testid="txtTiLeBoiThuongMoi"
                type="text"
                inputMode="numeric"
                className="bg-white tabular-nums"
                placeholder={s.damageCompPercentPlaceholder}
                disabled={isAdding}
                value={newCompPercent}
                onKeyDown={(e) => preventNonIntegerKeyDown(e)}
                onChange={(e) => {
                  setNewCompPercent(e.target.value);
                  setBanner(null);
                }}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-4">
              <Label htmlFor="txtMoTaHuHongMoi">{s.damageDescCol}</Label>
              <Input
                id="txtMoTaHuHongMoi"
                data-testid="txtMoTaHuHongMoi"
                type="text"
                maxLength={100}
                className="bg-white"
                placeholder={s.damageDescPlaceholder}
                disabled={isAdding}
                value={newDesc}
                onChange={(e) => {
                  setNewDesc(e.target.value);
                  setBanner(null);
                }}
              />
            </div>

            <div className="sm:col-span-2">
              <Button
                id="butThemMucHuHong"
                data-testid="butThemMucHuHong"
                type="button"
                className="w-full"
                disabled={isAdding}
                onClick={() => void handleAdd()}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{isAdding ? s.damageAddingButton : s.damageAddButton}</span>
              </Button>
            </div>
          </div>

          <label
            htmlFor="chkNgungLuuHanhMoi"
            className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700"
          >
            <Checkbox
              id="chkNgungLuuHanhMoi"
              data-testid="chkNgungLuuHanhMoi"
              checked={newRetiresBook}
              disabled={isAdding}
              onChange={(e) => {
                setNewRetiresBook(e.target.checked);
                setBanner(null);
              }}
            />
            <span>{s.damageRetireCheckboxLabel}</span>
            <Badge variant={newRetiresBook ? "danger" : "available"} className="text-[10px]">
              {newRetiresBook ? s.damageRetireBadgeYes : s.damageRetireBadgeNo}
            </Badge>
          </label>
        </div>

        {/* Damage Levels Table */}
        <div className="table-flush overflow-hidden rounded-xl border border-slate-200/90 bg-white">
          <Table id="tblMucHuHong" data-testid="tblMucHuHong">
            <TableHeader>
              <TableRow>
                <TableHead className="w-12 text-center">
                  {UI_STRINGS.common.stt}
                </TableHead>
                <TableHead className="w-36 text-right">{s.damageRateCol}</TableHead>
                <TableHead className="w-40 text-right">{s.damageCompRateCol}</TableHead>
                <TableHead className="w-40 text-center">{s.damageRetireCol}</TableHead>
                <TableHead>{s.damageDescCol}</TableHead>
                <TableHead className="w-40 text-right">
                  {UI_STRINGS.common.actions}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {damageQuery.isLoading ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-6 text-center text-slate-500">
                    {UI_STRINGS.app.loading}
                  </TableCell>
                </TableRow>
              ) : items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-6 text-center text-slate-500">
                    {s.damageEmptyMessage}
                  </TableCell>
                </TableRow>
              ) : (
                items.map((item, idx) => {
                  const isEditing = editingId === item.id;
                  const isBusy = busyRowId === item.id;
                  return (
                    <TableRow key={item.id} data-testid={`rowMucHuHong-${item.id}`}>
                      <TableCell className="text-center text-xs tabular-nums text-slate-400">
                        {idx + 1}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {isEditing ? (
                          <Input
                            id={`txtSuaTiLeHuHong-${item.id}`}
                            data-testid={`txtSuaTiLeHuHong-${item.id}`}
                            type="text"
                            inputMode="numeric"
                            className="ml-auto h-8 w-24 text-right tabular-nums"
                            disabled={isBusy}
                            value={editDamageRate}
                            onKeyDown={(e) => preventNonIntegerKeyDown(e)}
                            onChange={(e) => setEditDamageRate(e.target.value)}
                          />
                        ) : (
                          <Badge variant="warning">{item.damage_rate}%</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {isEditing ? (
                          <Input
                            id={`txtSuaTiLeBoiThuong-${item.id}`}
                            data-testid={`txtSuaTiLeBoiThuong-${item.id}`}
                            type="text"
                            inputMode="numeric"
                            className="ml-auto h-8 w-24 text-right tabular-nums"
                            disabled={isBusy}
                            value={editCompPercent}
                            onKeyDown={(e) => preventNonIntegerKeyDown(e)}
                            onChange={(e) => setEditCompPercent(e.target.value)}
                          />
                        ) : (
                          <span className="font-semibold text-[#1B4D3E]">
                            {formatCompensationRatePercent(item.compensation_rate)}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-center">
                        {isEditing ? (
                          <label
                            htmlFor={`chkSuaNgungLuuHanh-${item.id}`}
                            className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700"
                          >
                            <Checkbox
                              id={`chkSuaNgungLuuHanh-${item.id}`}
                              data-testid={`chkSuaNgungLuuHanh-${item.id}`}
                              checked={editRetiresBook}
                              disabled={isBusy}
                              onChange={(e) => setEditRetiresBook(e.target.checked)}
                            />
                            <span>
                              {editRetiresBook
                                ? s.damageRetireBadgeYes
                                : s.damageRetireBadgeNo}
                            </span>
                          </label>
                        ) : (
                          <Badge
                            variant={
                              item.retires_book !== false ? "danger" : "available"
                            }
                          >
                            {item.retires_book !== false
                              ? s.damageRetireBadgeYes
                              : s.damageRetireBadgeNo}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        {isEditing ? (
                          <Input
                            id={`txtSuaMoTaHuHong-${item.id}`}
                            data-testid={`txtSuaMoTaHuHong-${item.id}`}
                            type="text"
                            maxLength={100}
                            className="h-8"
                            disabled={isBusy}
                            value={editDesc}
                            onChange={(e) => setEditDesc(e.target.value)}
                          />
                        ) : (
                          <span className="text-sm text-slate-700">
                            {item.description || "—"}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              id={`butLuuSuaMucHuHong-${item.id}`}
                              data-testid={`butLuuSuaMucHuHong-${item.id}`}
                              type="button"
                              size="sm"
                              className="h-7 px-2 text-xs"
                              disabled={isBusy}
                              onClick={() => void handleSaveEdit(item.id)}
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{s.damageSaveRowButton}</span>
                            </Button>
                            <Button
                              id={`butHuySuaMucHuHong-${item.id}`}
                              data-testid={`butHuySuaMucHuHong-${item.id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-xs"
                              disabled={isBusy}
                              onClick={cancelEdit}
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              id={`butSuaMucHuHong-${item.id}`}
                              data-testid={`butSuaMucHuHong-${item.id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-xs"
                              disabled={busyRowId !== null}
                              onClick={() => startEdit(item)}
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{s.damageEditButton}</span>
                            </Button>
                            <Button
                              id={`butXoaMucHuHong-${item.id}`}
                              data-testid={`butXoaMucHuHong-${item.id}`}
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 border-red-200/90 px-2 text-xs text-red-700 hover:border-red-300 hover:bg-red-50 hover:text-red-800"
                              disabled={busyRowId !== null}
                              onClick={() => void handleDelete(item.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{s.damageDeleteButton}</span>
                            </Button>
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}
