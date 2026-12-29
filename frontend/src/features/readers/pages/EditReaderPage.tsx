import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, UserCog } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DatePickerVN } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RequiredFieldsLegend } from "@/components/ui/required-legend";
import { Select } from "@/components/ui/select";
import { UI_STRINGS } from "@/constants/ui-strings";
import type { FlashMessage } from "@/features/auth/context/use-auth";
import {
  getReaderDetailApi,
  READERS_QUERY_KEY,
  updateReaderApi,
  type ReaderDetail,
} from "@/features/readers/api/readers-api";
import {
  getSettingsApi,
  listCatalogApi,
  type CatalogItem,
  type SystemSettings,
} from "@/features/settings/api/settings-api";
import { ApiError } from "@/lib/api-client";
import {
  calculateCompletedAge,
  formatCurrencyVND,
  formatDateVN,
  parseDateVN,
} from "@/lib/formatters";
import {
  isValidEmail,
  normalizeTrimmedText,
  parsePositiveIntId,
} from "@/lib/validation";

interface OriginalSnapshot {
  full_name: string;
  reader_type_id: number;
  birth_date: string;
  address: string;
  email: string;
}

/**
 * MH06 — Edit Reader Info ("Màn hình Sửa thông tin độc giả", "QĐ1", Tables 5.12–5.13).
 */
export function EditReaderPage() {
  const { id: rawId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const readerId = parsePositiveIntId(rawId);
  const r = UI_STRINGS.readers;

  const [isLoading, setIsLoading] = useState(true);
  const [detail, setDetail] = useState<ReaderDetail | null>(null);
  const [readerTypes, setReaderTypes] = useState<CatalogItem[]>([]);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [snapshot, setSnapshot] = useState<OriginalSnapshot | null>(null);

  const [fullName, setFullName] = useState("");
  const [readerTypeId, setReaderTypeId] = useState("");
  const [birthDateText, setBirthDateText] = useState("");
  const [address, setAddress] = useState("");
  const [email, setEmail] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "warning" | "error";
    message: string;
    silentToast?: boolean;
  } | null>(null);

  const fullNameRef = useRef<HTMLInputElement>(null);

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
    setLoadFailed(false);
    setFeedback(null);

    void (async () => {
      try {
        const [catalogRes, settingsRes, readerRes] = await Promise.all([
          listCatalogApi("reader-types"),
          getSettingsApi(),
          getReaderDetailApi(readerId),
        ]);
        if (!active) {
          return;
        }
        setReaderTypes(catalogRes.items);
        setSettings(settingsRes);
        setDetail(readerRes);

        setFullName(readerRes.full_name);
        setReaderTypeId(String(readerRes.reader_type_id));
        setBirthDateText(formatDateVN(readerRes.birth_date));
        setAddress(readerRes.address);
        setEmail(readerRes.email);
        setSnapshot({
          full_name: normalizeTrimmedText(readerRes.full_name),
          reader_type_id: readerRes.reader_type_id,
          birth_date: readerRes.birth_date,
          address: normalizeTrimmedText(readerRes.address),
          email: normalizeTrimmedText(readerRes.email),
        });

        setTimeout(() => {
          fullNameRef.current?.focus();
        }, 0);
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
        setLoadFailed(true);
        setFeedback({
          type: "error",
          message:
            err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
        });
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

  function validateBirthDateLive(nextBirthText: string) {
    if (!detail || !settings || !snapshot) {
      return;
    }
    if (nextBirthText.trim().length === 10) {
      const birthIso = parseDateVN(nextBirthText);
      if (!birthIso) {
        setFeedback({
          type: "error",
          message: r.errors.birthDateInvalid,
          silentToast: true,
        });
        return;
      }
      if (birthIso > detail.card_created_date) {
        setFeedback({
          type: "error",
          message: r.errors.birthAfterCreated,
          silentToast: true,
        });
        return;
      }
      if (birthIso !== snapshot.birth_date) {
        const age = calculateCompletedAge(birthIso, detail.card_created_date);
        if (
          age !== null &&
          (age < settings.TuoiToiThieu || age > settings.TuoiToiDa)
        ) {
          setFeedback({
            type: "error",
            message: r.errors.ageOutOfRangeCreate(
              settings.TuoiToiThieu,
              settings.TuoiToiDa,
              age
            ),
            silentToast: true,
          });
          return;
        }
      }
    }

    setFeedback(null);
  }

  function validateEmailLive(nextEmail: string) {
    const trimmed = normalizeTrimmedText(nextEmail);
    if (trimmed && !isValidEmail(trimmed)) {
      setFeedback({
        type: "error",
        message: r.errors.emailInvalid,
        silentToast: true,
      });
      return;
    }

    setFeedback(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      isSubmitting ||
      isLoading ||
      loadFailed ||
      !detail ||
      !snapshot ||
      !settings ||
      readerId === null
    ) {
      return;
    }

    const trimmedName = normalizeTrimmedText(fullName);
    const trimmedAddress = normalizeTrimmedText(address);
    const trimmedEmail = normalizeTrimmedText(email);
    const birthIso = parseDateVN(birthDateText);
    const parsedTypeId = Number(readerTypeId);

    // Table 5.13 #3 (1): if all 5 normalized fields equal original snapshot, show notice & skip PUT.
    if (
      birthIso !== null &&
      trimmedName === snapshot.full_name &&
      parsedTypeId === snapshot.reader_type_id &&
      birthIso === snapshot.birth_date &&
      trimmedAddress === snapshot.address &&
      trimmedEmail === snapshot.email
    ) {
      setFeedback({ type: "warning", message: r.noChangeMessage });
      return;
    }

    if (!trimmedName || trimmedName.length > 100) {
      setFeedback({ type: "error", message: r.errors.fullNameInvalid });
      return;
    }
    if (!readerTypeId) {
      setFeedback({ type: "error", message: r.errors.readerTypeRequired });
      return;
    }
    if (!birthIso) {
      setFeedback({ type: "error", message: r.errors.birthDateInvalid });
      return;
    }
    if (birthIso > detail.card_created_date) {
      setFeedback({ type: "error", message: r.errors.birthAfterCreated });
      return;
    }
    if (birthIso !== snapshot.birth_date) {
      const age = calculateCompletedAge(birthIso, detail.card_created_date);
      if (
        age === null ||
        age < settings.TuoiToiThieu ||
        age > settings.TuoiToiDa
      ) {
        setFeedback({
          type: "error",
          message: r.errors.ageOutOfRangeCreate(
            settings.TuoiToiThieu,
            settings.TuoiToiDa,
            age ?? 0
          ),
        });
        return;
      }
    }
    if (!trimmedAddress || trimmedAddress.length > 200) {
      setFeedback({ type: "error", message: r.errors.addressInvalid });
      return;
    }
    if (!isValidEmail(trimmedEmail)) {
      setFeedback({ type: "error", message: r.errors.emailInvalid });
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);

    try {
      await updateReaderApi(readerId, {
        full_name: trimmedName,
        reader_type_id: parsedTypeId,
        birth_date: birthIso,
        address: trimmedAddress,
        email: trimmedEmail,
      });
      await queryClient.invalidateQueries({ queryKey: READERS_QUERY_KEY });
      navigate("/readers", {
        replace: true,
        state: {
          flash: {
            type: "success",
            message: r.updateSuccessMessage,
          } satisfies FlashMessage,
        },
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        await queryClient.invalidateQueries({ queryKey: READERS_QUERY_KEY });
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
      setFeedback({
        type: "error",
        message:
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
      });
      setIsSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        icon={<UserCog className="h-5 w-5" aria-hidden="true" />}
        title={r.editTitle}
        subtitle={r.editSubtitle}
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
          {feedback ? (
            <Alert
              id="lblThongBao"
              data-testid="lblThongBao"
              variant={feedback.type}
              silentToast={feedback.silentToast}
            >
              {feedback.message}
            </Alert>
          ) : null}

          {/* Immutable Reader Summary Row */}
          <dl className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4 sm:grid-cols-4">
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
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {r.cardCreatedDateLabel}
              </dt>
              <dd
                id="lblNgayLapThe"
                data-testid="lblNgayLapThe"
                className="mt-1 text-sm font-semibold text-slate-900 tabular-nums"
              >
                {isLoading || !detail ? "—" : formatDateVN(detail.card_created_date)}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {r.cardExpiryDateLabel}
              </dt>
              <dd
                id="lblNgayHetHan"
                data-testid="lblNgayHetHan"
                className="mt-1 text-sm font-semibold text-[#2D7A62] tabular-nums"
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

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <RequiredFieldsLegend />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="txtHoTen" required>{r.fullNameLabel}</Label>
                <Input
                  ref={fullNameRef}
                  id="txtHoTen"
                  data-testid="txtHoTen"
                  type="text"
                  maxLength={105}
                  placeholder={r.fullNamePlaceholder}
                  disabled={isLoading || loadFailed || isSubmitting}
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    setFeedback(null);
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cboLoaiDocGia" required>{r.readerTypeLabel}</Label>
                <Select
                  id="cboLoaiDocGia"
                  data-testid="cboLoaiDocGia"
                  disabled={isLoading || loadFailed || isSubmitting}
                  value={readerTypeId}
                  onChange={(e) => {
                    setReaderTypeId(e.target.value);
                    setFeedback(null);
                  }}
                >
                  <option value="">{r.readerTypeSelectPlaceholder}</option>
                  {readerTypes.map((rt) => (
                    <option key={rt.id} value={String(rt.id)}>
                      {rt.name}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="dtpNgaySinh" required>{r.birthDateLabel}</Label>
                <DatePickerVN
                  id="dtpNgaySinh"
                  data-testid="dtpNgaySinh"
                  disabled={isLoading || loadFailed || isSubmitting}
                  maxIso={detail?.card_created_date}
                  value={birthDateText}
                  onChange={(next) => {
                    setBirthDateText(next);
                    validateBirthDateLive(next);
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="txtEmail" required>{r.emailLabel}</Label>
                <Input
                  id="txtEmail"
                  data-testid="txtEmail"
                  type="email"
                  maxLength={105}
                  placeholder={r.emailPlaceholder}
                  disabled={isLoading || loadFailed || isSubmitting}
                  value={email}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setEmail(nextVal);
                    if (feedback?.message === r.errors.emailInvalid) {
                      const trimmed = normalizeTrimmedText(nextVal);
                      if (!trimmed || isValidEmail(trimmed)) {
                        setFeedback(null);
                      }
                    } else if (feedback) {
                      setFeedback(null);
                    }
                  }}
                  onBlur={() => validateEmailLive(email)}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="txtDiaChi" required>{r.addressLabel}</Label>
                <Input
                  id="txtDiaChi"
                  data-testid="txtDiaChi"
                  type="text"
                  maxLength={205}
                  placeholder={r.addressPlaceholder}
                  disabled={isLoading || loadFailed || isSubmitting}
                  value={address}
                  onChange={(e) => {
                    setAddress(e.target.value);
                    setFeedback(null);
                  }}
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-5">
              <Button
                id="butHuy"
                data-testid="butHuy"
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => navigate("/readers")}
              >
                {UI_STRINGS.common.cancel}
              </Button>
              <Button
                id="butLuuCapNhat"
                data-testid="butLuuCapNhat"
                type="submit"
                disabled={isLoading || loadFailed || isSubmitting}
              >
                {isSubmitting
                  ? UI_STRINGS.common.saving
                  : UI_STRINGS.common.saveChanges}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
