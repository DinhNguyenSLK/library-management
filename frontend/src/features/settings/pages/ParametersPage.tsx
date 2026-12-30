import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, RotateCcw, Save, SlidersHorizontal } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RequiredFieldsLegend } from "@/components/ui/required-legend";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  getSettingsApi,
  SETTINGS_QUERY_KEY,
  updateSettingsApi,
  type SystemSettings,
  type SystemSettingsUpdatePayload,
} from "@/features/settings/api/settings-api";
import { DamageLevelsSection } from "@/features/settings/components/DamageLevelsSection";
import { ApiError } from "@/lib/api-client";
import {
  formatCompensationRatePercent,
  formatCurrencyVND,
} from "@/lib/formatters";
import {
  MAX_DAILY_FINE_RATE,
  MAX_PG_INT32,
  parseCompensationRateInput,
  parseStrictNonNegativeInt,
  preventNonDecimalKeyDown,
  preventNonIntegerKeyDown,
} from "@/lib/validation";

interface FormValues {
  TuoiToiThieu: string;
  TuoiToiDa: string;
  ThoiHanThe: string;
  KhoangCachNamXuatBanToiDa: string;
  SoSachMuonToiDa: string;
  SoNgayMuonToiDa: string;
  MucPhatMoiNgay: string;
  TiLeBoiThuong: string;
  ApDungPhatTraTre: boolean;
  ApDungBoiThuong: boolean;
}

interface BannerState {
  variant: "info" | "success" | "warning" | "error";
  message: string;
}

const EMPTY_FORM: FormValues = {
  TuoiToiThieu: "",
  TuoiToiDa: "",
  ThoiHanThe: "",
  KhoangCachNamXuatBanToiDa: "",
  SoSachMuonToiDa: "",
  SoNgayMuonToiDa: "",
  MucPhatMoiNgay: "",
  TiLeBoiThuong: "",
  ApDungPhatTraTre: true,
  ApDungBoiThuong: true,
};

function settingsToForm(settings: SystemSettings): FormValues {
  return {
    TuoiToiThieu: String(settings.TuoiToiThieu),
    TuoiToiDa: String(settings.TuoiToiDa),
    ThoiHanThe: String(settings.ThoiHanThe),
    KhoangCachNamXuatBanToiDa: String(settings.KhoangCachNamXuatBanToiDa),
    SoSachMuonToiDa: String(settings.SoSachMuonToiDa),
    SoNgayMuonToiDa: String(settings.SoNgayMuonToiDa),
    MucPhatMoiNgay: String(settings.MucPhatMoiNgay),
    TiLeBoiThuong: String(settings.TiLeBoiThuong),
    ApDungPhatTraTre: settings.ApDungPhatTraTre ?? true,
    ApDungBoiThuong: settings.ApDungBoiThuong ?? true,
  };
}

/**
 * MH19 — Edit Regulation Parameters ("Màn hình Thay đổi tham số qui định", Tables 5.38–5.39).
 */
export function ParametersPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data, isLoading, isError, error } = useQuery({
    queryKey: SETTINGS_QUERY_KEY,
    queryFn: getSettingsApi,
    staleTime: 0,
    retry: false,
  });

  const [snapshot, setSnapshot] = useState<SystemSettings | null>(null);
  const [form, setForm] = useState<FormValues>(EMPTY_FORM);
  const [banner, setBanner] = useState<BannerState | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (data) {
      setSnapshot(data);
      setForm(settingsToForm(data));
    }
  }, [data]);

  const effectiveBanner: BannerState | null = banner
    ? banner
    : isError
      ? {
          variant: "error",
          message:
            error instanceof ApiError
              ? error.message
              : UI_STRINGS.errors.unexpectedError,
        }
      : null;

  function updateField<K extends keyof FormValues>(field: K, value: FormValues[K]) {
    setForm((prev) => ({ ...prev, [field]: value }));
    setBanner(null);
  }

  function handleReset() {
    if (snapshot) {
      setForm(settingsToForm(snapshot));
    }
    setBanner(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving || !snapshot) {
      return;
    }

    const s = UI_STRINGS.settingsParams;
    const textFields = [
      form.TuoiToiThieu,
      form.TuoiToiDa,
      form.ThoiHanThe,
      form.KhoangCachNamXuatBanToiDa,
      form.SoSachMuonToiDa,
      form.SoNgayMuonToiDa,
      form.MucPhatMoiNgay,
      form.TiLeBoiThuong,
    ];
    const allFilled = textFields.every((v) => v.trim() !== "");
    if (!allFilled) {
      setBanner({ variant: "error", message: s.errors.requiredAll });
      return;
    }

    const minAge = parseStrictNonNegativeInt(form.TuoiToiThieu);
    const maxAge = parseStrictNonNegativeInt(form.TuoiToiDa);
    const cardMonths = parseStrictNonNegativeInt(form.ThoiHanThe);
    const publishGap = parseStrictNonNegativeInt(form.KhoangCachNamXuatBanToiDa);
    const maxBooks = parseStrictNonNegativeInt(form.SoSachMuonToiDa);
    const maxDays = parseStrictNonNegativeInt(form.SoNgayMuonToiDa);
    const dailyFine = parseStrictNonNegativeInt(form.MucPhatMoiNgay);
    const compRate = parseCompensationRateInput(form.TiLeBoiThuong);

    if (minAge === null || minAge > MAX_PG_INT32) {
      setBanner({ variant: "error", message: s.errors.minAgeInvalid });
      return;
    }
    if (maxAge === null || maxAge <= 0 || maxAge > MAX_PG_INT32) {
      setBanner({ variant: "error", message: s.errors.maxAgeInvalid });
      return;
    }
    if (minAge >= maxAge) {
      setBanner({ variant: "error", message: s.errors.minAgeInvalid });
      return;
    }
    if (cardMonths === null || cardMonths <= 0 || cardMonths > MAX_PG_INT32) {
      setBanner({ variant: "error", message: s.errors.cardMonthsInvalid });
      return;
    }
    if (publishGap === null || publishGap > MAX_PG_INT32) {
      setBanner({ variant: "error", message: s.errors.publishGapInvalid });
      return;
    }
    if (maxBooks === null || maxBooks <= 0 || maxBooks > MAX_PG_INT32) {
      setBanner({ variant: "error", message: s.errors.maxBooksInvalid });
      return;
    }
    if (maxDays === null || maxDays <= 0 || maxDays > MAX_PG_INT32) {
      setBanner({ variant: "error", message: s.errors.maxDaysInvalid });
      return;
    }
    if (dailyFine === null || dailyFine > MAX_DAILY_FINE_RATE) {
      setBanner({ variant: "error", message: s.errors.dailyFineInvalid });
      return;
    }
    if (compRate === null) {
      setBanner({ variant: "error", message: s.errors.compensationInvalid });
      return;
    }

    const parsed: SystemSettings = {
      TuoiToiThieu: minAge,
      TuoiToiDa: maxAge,
      ThoiHanThe: cardMonths,
      KhoangCachNamXuatBanToiDa: publishGap,
      SoSachMuonToiDa: maxBooks,
      SoNgayMuonToiDa: maxDays,
      MucPhatMoiNgay: dailyFine,
      TiLeBoiThuong: compRate,
      ApDungPhatTraTre: form.ApDungPhatTraTre,
      ApDungBoiThuong: form.ApDungBoiThuong,
    };

    const diff: SystemSettingsUpdatePayload = {};
    const numericKeys = [
      "TuoiToiThieu",
      "TuoiToiDa",
      "ThoiHanThe",
      "KhoangCachNamXuatBanToiDa",
      "SoSachMuonToiDa",
      "SoNgayMuonToiDa",
      "MucPhatMoiNgay",
      "TiLeBoiThuong",
    ] as const;
    for (const key of numericKeys) {
      if (parsed[key] !== snapshot[key]) {
        diff[key] = parsed[key];
      }
    }
    if (form.ApDungPhatTraTre !== (snapshot.ApDungPhatTraTre ?? true)) {
      diff.ApDungPhatTraTre = form.ApDungPhatTraTre;
    }
    if (form.ApDungBoiThuong !== (snapshot.ApDungBoiThuong ?? true)) {
      diff.ApDungBoiThuong = form.ApDungBoiThuong;
    }

    if (Object.keys(diff).length === 0) {
      setBanner({ variant: "warning", message: s.noChangeMessage });
      return;
    }

    setIsSaving(true);
    setBanner(null);

    try {
      const response = await updateSettingsApi(diff);
      setSnapshot(response.settings);
      setForm(settingsToForm(response.settings));
      queryClient.setQueryData(SETTINGS_QUERY_KEY, response.settings);
      setBanner({
        variant: response.changed ? "success" : "warning",
        message: response.message,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setBanner({ variant: "error", message: err.message });
      } else {
        setBanner({ variant: "error", message: UI_STRINGS.errors.unexpectedError });
      }
    } finally {
      setIsSaving(false);
    }
  }

  const s = UI_STRINGS.settingsParams;
  const saveDisabled = isLoading || isError || !snapshot || isSaving;
  const dailyFinePreview = parseStrictNonNegativeInt(form.MucPhatMoiNgay);
  const compRatePreview = parseCompensationRateInput(form.TiLeBoiThuong);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        icon={<SlidersHorizontal className="h-5 w-5" aria-hidden="true" />}
        title={s.pageTitle}
        subtitle={s.subtitle}
        actions={
          <Button
            id="butQuayLai"
            data-testid="butQuayLai"
            type="button"
            variant="outline"
            onClick={() => navigate("/")}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{UI_STRINGS.common.back}</span>
          </Button>
        }
      />

      <Alert variant="info">{s.forwardOnlyNotice}</Alert>

      {effectiveBanner ? (
        <Alert
          id="lblThongBao"
          data-testid="lblThongBao"
          variant={effectiveBanner.variant}
        >
          {effectiveBanner.message}
        </Alert>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        <RequiredFieldsLegend />
        {/* "QĐ1" — Reader Age & Card Validity */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{s.sectionReader}</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="numTuoiToiThieu" required>
                {s.minAgeLabel} ({s.minAgeUnit})
              </Label>
              <Input
                id="numTuoiToiThieu"
                data-testid="numTuoiToiThieu"
                type="text"
                inputMode="numeric"
                className="tabular-nums"
                disabled={isLoading || isError || isSaving}
                value={form.TuoiToiThieu}
                onKeyDown={(e) => preventNonIntegerKeyDown(e)}
                onChange={(e) => updateField("TuoiToiThieu", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="numTuoiToiDa" required>
                {s.maxAgeLabel} ({s.maxAgeUnit})
              </Label>
              <Input
                id="numTuoiToiDa"
                data-testid="numTuoiToiDa"
                type="text"
                inputMode="numeric"
                className="tabular-nums"
                disabled={isLoading || isError || isSaving}
                value={form.TuoiToiDa}
                onKeyDown={(e) => preventNonIntegerKeyDown(e)}
                onChange={(e) => updateField("TuoiToiDa", e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="numThoiHanThe" required>
                {s.cardMonthsLabel} ({s.cardMonthsUnit})
              </Label>
              <Input
                id="numThoiHanThe"
                data-testid="numThoiHanThe"
                type="text"
                inputMode="numeric"
                className="tabular-nums"
                disabled={isLoading || isError || isSaving}
                value={form.ThoiHanThe}
                onKeyDown={(e) => preventNonIntegerKeyDown(e)}
                onChange={(e) => updateField("ThoiHanThe", e.target.value)}
              />
            </div>
          </CardContent>
        </Card>

        {/* "QĐ4" — Publish Year Gap & "QĐ6" — Borrow Limits (1:2 proportional grid matching QĐ1 inputs) */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          <Card className="flex flex-col md:col-span-1">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{s.sectionBook}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col justify-between gap-2">
              <Label htmlFor="numKhoangCachNamXB" className="leading-snug" required>
                {s.publishGapLabel} ({s.publishGapUnit})
              </Label>
              <Input
                id="numKhoangCachNamXB"
                data-testid="numKhoangCachNamXB"
                type="text"
                inputMode="numeric"
                className="tabular-nums"
                disabled={isLoading || isError || isSaving}
                value={form.KhoangCachNamXuatBanToiDa}
                onKeyDown={(e) => preventNonIntegerKeyDown(e)}
                onChange={(e) =>
                  updateField("KhoangCachNamXuatBanToiDa", e.target.value)
                }
              />
            </CardContent>
          </Card>

          <Card className="flex flex-col md:col-span-2">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{s.sectionBorrow}</CardTitle>
            </CardHeader>
            <CardContent className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col justify-between gap-2">
                <Label htmlFor="numSoSachMuonToiDa" className="leading-snug" required>
                  {s.maxBorrowBooksLabel} ({s.maxBorrowBooksUnit})
                </Label>
                <Input
                  id="numSoSachMuonToiDa"
                  data-testid="numSoSachMuonToiDa"
                  type="text"
                  inputMode="numeric"
                  className="tabular-nums"
                  disabled={isLoading || isError || isSaving}
                  value={form.SoSachMuonToiDa}
                  onKeyDown={(e) => preventNonIntegerKeyDown(e)}
                  onChange={(e) => updateField("SoSachMuonToiDa", e.target.value)}
                />
              </div>
              <div className="flex flex-col justify-between gap-2">
                <Label htmlFor="numSoNgayMuonToiDa" className="leading-snug" required>
                  {s.maxBorrowDaysLabel} ({s.maxBorrowDaysUnit})
                </Label>
                <Input
                  id="numSoNgayMuonToiDa"
                  data-testid="numSoNgayMuonToiDa"
                  type="text"
                  inputMode="numeric"
                  className="tabular-nums"
                  disabled={isLoading || isError || isSaving}
                  value={form.SoNgayMuonToiDa}
                  onKeyDown={(e) => preventNonIntegerKeyDown(e)}
                  onChange={(e) => updateField("SoNgayMuonToiDa", e.target.value)}
                />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* "QĐ7" & "QĐ9" — Fine Rate & Compensation Rate with Independent Policy Toggles */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">{s.sectionFineComp}</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Late Fine Policy Toggle + Input */}
            <div
              className={`space-y-2.5 rounded-xl border p-3.5 transition-colors ${
                form.ApDungPhatTraTre
                  ? "border-slate-200/90 bg-white"
                  : "border-slate-200/70 bg-slate-50/75"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="chkApDungPhatTraTre"
                  className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800"
                >
                  <Checkbox
                    id="chkApDungPhatTraTre"
                    data-testid="chkApDungPhatTraTre"
                    checked={form.ApDungPhatTraTre}
                    disabled={isLoading || isError || isSaving}
                    onChange={(e) =>
                      updateField("ApDungPhatTraTre", e.target.checked)
                    }
                  />
                  <span>{s.applyLateFineLabel}</span>
                </label>
                <Badge variant={form.ApDungPhatTraTre ? "available" : "secondary"}>
                  {form.ApDungPhatTraTre
                    ? s.policyActiveBadge
                    : s.policyInactiveBadge}
                </Badge>
              </div>
              <Label htmlFor="numMucPhatMoiNgay" required={form.ApDungPhatTraTre}>
                {s.dailyFineLabel} ({s.dailyFineUnit})
              </Label>
              <Input
                id="numMucPhatMoiNgay"
                data-testid="numMucPhatMoiNgay"
                type="text"
                inputMode="numeric"
                className="tabular-nums"
                disabled={isLoading || isError || isSaving || !form.ApDungPhatTraTre}
                value={form.MucPhatMoiNgay}
                onKeyDown={(e) => preventNonIntegerKeyDown(e)}
                onChange={(e) => updateField("MucPhatMoiNgay", e.target.value)}
              />
              {!form.ApDungPhatTraTre ? (
                <p className="text-xs text-amber-700">{s.lateFineDisabledHint}</p>
              ) : dailyFinePreview !== null ? (
                <p className="text-xs font-medium text-[#2D7A62] tabular-nums">
                  {s.dailyFinePreview(formatCurrencyVND(dailyFinePreview))}
                </p>
              ) : null}
            </div>

            {/* Loss / Damage Compensation Policy Toggle + Input */}
            <div
              className={`space-y-2.5 rounded-xl border p-3.5 transition-colors ${
                form.ApDungBoiThuong
                  ? "border-slate-200/90 bg-white"
                  : "border-slate-200/70 bg-slate-50/75"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="chkApDungBoiThuong"
                  className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800"
                >
                  <Checkbox
                    id="chkApDungBoiThuong"
                    data-testid="chkApDungBoiThuong"
                    checked={form.ApDungBoiThuong}
                    disabled={isLoading || isError || isSaving}
                    onChange={(e) =>
                      updateField("ApDungBoiThuong", e.target.checked)
                    }
                  />
                  <span>{s.applyCompensationLabel}</span>
                </label>
                <Badge variant={form.ApDungBoiThuong ? "available" : "secondary"}>
                  {form.ApDungBoiThuong
                    ? s.policyActiveBadge
                    : s.policyInactiveBadge}
                </Badge>
              </div>
              <Label htmlFor="numTiLeBoiThuong" required={form.ApDungBoiThuong}>
                {s.compensationRateLabel}
              </Label>
              <Input
                id="numTiLeBoiThuong"
                data-testid="numTiLeBoiThuong"
                type="text"
                inputMode="decimal"
                className="tabular-nums"
                disabled={isLoading || isError || isSaving || !form.ApDungBoiThuong}
                value={form.TiLeBoiThuong}
                onKeyDown={(e) => preventNonDecimalKeyDown(e)}
                onChange={(e) => updateField("TiLeBoiThuong", e.target.value)}
              />
              {!form.ApDungBoiThuong ? (
                <p className="text-xs text-amber-700">
                  {s.compensationDisabledHint}
                </p>
              ) : (
                <p className="text-xs text-slate-500">
                  {compRatePreview !== null
                    ? s.compensationPreview(
                        formatCompensationRatePercent(compRatePreview)
                      )
                    : s.compensationRateHint}
                </p>
              )}
            </div>
          </CardContent>
        </Card>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200/80 pt-5">
          <Button
            id="butHuyThayDoi"
            data-testid="butHuyThayDoi"
            type="button"
            variant="outline"
            disabled={isLoading || isSaving || !snapshot}
            onClick={handleReset}
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>{s.resetButton}</span>
          </Button>
          <Button
            id="butLuuThamSo"
            data-testid="butLuuThamSo"
            type="submit"
            disabled={saveDisabled}
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>{isSaving ? s.savingButton : s.saveButton}</span>
          </Button>
        </div>
      </form>

      {/* Configurable Damage Percentage -> Compensation Table (`MUCHUHONG`) */}
      <DamageLevelsSection compensationEnabled={form.ApDungBoiThuong} />
    </div>
  );
}
