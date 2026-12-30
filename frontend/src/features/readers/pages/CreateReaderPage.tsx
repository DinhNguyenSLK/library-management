import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, BookUp, Printer, RotateCcw, UserPlus } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DatePickerVN } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RequiredFieldsLegend } from "@/components/ui/required-legend";
import { Select } from "@/components/ui/select";
import { FUNCTION_IDS } from "@/constants/permissions";
import { UI_STRINGS } from "@/constants/ui-strings";
import { useAuth } from "@/features/auth/context/use-auth";
import {
  checkDuplicateReadersApi,
  createReaderApi,
  READERS_QUERY_KEY,
  type ReaderCreatePayload,
  type ReaderDuplicateMatch,
  type ReaderRecord,
} from "@/features/readers/api/readers-api";
import { ReaderCardPrintBM1 } from "@/features/readers/components/ReaderPrintTemplates";
import {
  catalogQueryKey,
  getSettingsApi,
  listCatalogApi,
  SETTINGS_QUERY_KEY,
} from "@/features/settings/api/settings-api";
import { ApiError } from "@/lib/api-client";
import {
  addMonthsClamped,
  calculateCompletedAge,
  formatDateVN,
  formatIntegerVN,
  getTodayIsoVN,
  parseDateVN,
} from "@/lib/formatters";
import { isValidEmail, normalizeTrimmedText } from "@/lib/validation";

interface DuplicateReaderModalState {
  payload: ReaderCreatePayload;
  matches: ReaderDuplicateMatch[];
  total: number;
}

/**
 * MH05 — Create Reader Card ("Màn hình Lập thẻ độc giả", BM1, "QĐ1", Tables 5.10–5.11).
 */
export function CreateReaderPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();

  const canSearchReaders = hasPermission(FUNCTION_IDS.MANAGE_READERS);
  const canBorrowBooks = hasPermission(FUNCTION_IDS.BORROW_BOOKS);

  const readerTypesQuery = useQuery({
    queryKey: catalogQueryKey("reader-types"),
    queryFn: () => listCatalogApi("reader-types"),
    retry: false,
  });

  const settingsQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEY,
    queryFn: getSettingsApi,
    retry: false,
  });

  const todayIso = getTodayIsoVN();
  const [fullName, setFullName] = useState("");
  const [readerTypeId, setReaderTypeId] = useState("");
  const [birthDateText, setBirthDateText] = useState("");
  const [address, setAddress] = useState("");
  const [email, setEmail] = useState("");
  const [cardCreatedText, setCardCreatedText] = useState(() => formatDateVN(todayIso));

  const [savedReader, setSavedReader] = useState<ReaderRecord | null>(null);
  const [duplicateModal, setDuplicateModal] = useState<DuplicateReaderModalState | null>(
    null
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
    silentToast?: boolean;
  } | null>(null);

  const fullNameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fullNameRef.current?.focus();
  }, []);

  const r = UI_STRINGS.readers;
  const readerTypes = readerTypesQuery.data?.items ?? [];
  const settings = settingsQuery.data;
  const isMetadataLoading = readerTypesQuery.isLoading || settingsQuery.isLoading;
  const metadataError = readerTypesQuery.isError
    ? readerTypesQuery.error instanceof ApiError
      ? readerTypesQuery.error.message
      : UI_STRINGS.errors.unexpectedError
    : settingsQuery.isError
      ? settingsQuery.error instanceof ApiError
        ? settingsQuery.error.message
        : UI_STRINGS.errors.unexpectedError
      : null;

  const isLocked = savedReader !== null;

  // Formula (2.1): live preview of `NgayHetHan = NgayLapThe + ThoiHanThe`.
  const computedExpiryDisplay = useMemo(() => {
    if (savedReader) {
      return formatDateVN(savedReader.card_expiry_date);
    }
    if (!settings) {
      return "—";
    }
    const createdIso = parseDateVN(cardCreatedText);
    if (!createdIso || createdIso > getTodayIsoVN()) {
      return "—";
    }
    const expiryIso = addMonthsClamped(createdIso, settings.ThoiHanThe);
    return expiryIso ? formatDateVN(expiryIso) : "—";
  }, [cardCreatedText, savedReader, settings]);

  const computedAgeInfo = useMemo(() => {
    const birthIso = savedReader ? savedReader.birth_date : parseDateVN(birthDateText);
    const createdIso = savedReader
      ? savedReader.card_created_date
      : parseDateVN(cardCreatedText);
    if (!birthIso || !createdIso || birthIso > createdIso || !settings) {
      return null;
    }
    const age = calculateCompletedAge(birthIso, createdIso);
    if (age === null) {
      return null;
    }
    const valid = age >= settings.TuoiToiThieu && age <= settings.TuoiToiDa;
    return { age, valid };
  }, [birthDateText, cardCreatedText, savedReader, settings]);

  function runEarlyWarningCheck(
    nextBirthText: string,
    nextCreatedText: string,
    nextEmail: string,
    checkEmailSyntax: boolean
  ) {
    const currentTodayIso = getTodayIsoVN();
    const createdIso = parseDateVN(nextCreatedText);
    if (!nextCreatedText.trim() || !createdIso) {
      setFeedback({
        type: "error",
        message: r.errors.cardCreatedDateInvalid,
        silentToast: true,
      });
      return;
    }
    if (createdIso > currentTodayIso) {
      setFeedback({
        type: "error",
        message: r.errors.cardCreatedFuture,
        silentToast: true,
      });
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
      if (birthIso > createdIso) {
        setFeedback({
          type: "error",
          message: r.errors.birthAfterCreated,
          silentToast: true,
        });
        return;
      }
      if (settings) {
        const age = calculateCompletedAge(birthIso, createdIso);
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

    if (checkEmailSyntax) {
      const normalizedEmail = normalizeTrimmedText(nextEmail);
      if (normalizedEmail && !isValidEmail(normalizedEmail)) {
        setFeedback({
          type: "error",
          message: r.errors.emailInvalid,
          silentToast: true,
        });
        return;
      }
    }

    setFeedback(null);
  }

  function handleBirthDateChange(next: string) {
    setBirthDateText(next);
    if (!isLocked) {
      runEarlyWarningCheck(next, cardCreatedText, email, false);
    }
  }

  function handleCardCreatedChange(next: string) {
    setCardCreatedText(next);
    if (!isLocked) {
      runEarlyWarningCheck(birthDateText, next, email, false);
    }
  }

  function handleEmailChange(next: string) {
    setEmail(next);
    if (!isLocked && feedback?.message === r.errors.emailInvalid) {
      const normalized = normalizeTrimmedText(next);
      if (!normalized || isValidEmail(normalized)) {
        runEarlyWarningCheck(birthDateText, cardCreatedText, next, false);
      }
    }
  }

  function handleEmailBlur() {
    if (!isLocked) {
      runEarlyWarningCheck(birthDateText, cardCreatedText, email, true);
    }
  }

  async function executeCreateReader(payload: ReaderCreatePayload) {
    const created = await createReaderApi(payload);

    setFullName(created.full_name);
    setAddress(created.address);
    setEmail(created.email);
    setSavedReader(created);
    setFeedback({
      type: "success",
      message: r.createSuccessMessage(
        created.id,
        formatDateVN(created.card_expiry_date)
      ),
    });

    await Promise.all([
      queryClient.invalidateQueries({ queryKey: READERS_QUERY_KEY }),
      queryClient.invalidateQueries({ queryKey: ["dashboard", "summary"] }),
    ]);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting || isLocked || isMetadataLoading || metadataError || !settings) {
      return;
    }

    const trimmedName = normalizeTrimmedText(fullName);
    const trimmedAddress = normalizeTrimmedText(address);
    const trimmedEmail = normalizeTrimmedText(email);
    const currentTodayIso = getTodayIsoVN();

    if (!trimmedName || trimmedName.length > 100) {
      setFeedback({ type: "error", message: r.errors.fullNameInvalid });
      return;
    }
    if (!readerTypeId) {
      setFeedback({ type: "error", message: r.errors.readerTypeRequired });
      return;
    }

    const birthIso = parseDateVN(birthDateText);
    if (!birthIso) {
      setFeedback({ type: "error", message: r.errors.birthDateInvalid });
      return;
    }

    if (!trimmedAddress || trimmedAddress.length > 200) {
      setFeedback({ type: "error", message: r.errors.addressInvalid });
      return;
    }
    if (!isValidEmail(trimmedEmail)) {
      setFeedback({ type: "error", message: r.errors.emailInvalid });
      return;
    }

    const createdIso = parseDateVN(cardCreatedText);
    if (!createdIso) {
      setFeedback({ type: "error", message: r.errors.cardCreatedDateInvalid });
      return;
    }
    if (createdIso > currentTodayIso) {
      setFeedback({ type: "error", message: r.errors.cardCreatedFuture });
      return;
    }
    if (birthIso > createdIso) {
      setFeedback({ type: "error", message: r.errors.birthAfterCreated });
      return;
    }

    const age = calculateCompletedAge(birthIso, createdIso);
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

    const payload: ReaderCreatePayload = {
      full_name: trimmedName,
      reader_type_id: Number(readerTypeId),
      birth_date: birthIso,
      address: trimmedAddress,
      email: trimmedEmail,
      card_created_date: createdIso,
    };

    setIsSubmitting(true);
    setFeedback(null);

    try {
      const duplicateCheck = await checkDuplicateReadersApi({
        full_name: payload.full_name,
        birth_date: payload.birth_date,
        email: payload.email,
      });

      const emailConflict = duplicateCheck.items.find((item) => item.matched_email);
      if (emailConflict) {
        setFeedback({
          type: "error",
          message: r.duplicateEmailBlockedError(
            payload.email,
            emailConflict.id,
            emailConflict.full_name
          ),
        });
        return;
      }

      if (duplicateCheck.items.length > 0) {
        setDuplicateModal({
          payload,
          matches: duplicateCheck.items,
          total: duplicateCheck.total,
        });
        return;
      }

      await executeCreateReader(payload);
    } catch (err) {
      setFeedback({
        type: "error",
        message:
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleCancelDuplicateModal() {
    setDuplicateModal(null);
  }

  async function handleConfirmDuplicateModal() {
    if (!duplicateModal || isSubmitting || isLocked) {
      return;
    }
    const pendingPayload = duplicateModal.payload;
    setDuplicateModal(null);
    setIsSubmitting(true);
    setFeedback(null);

    try {
      await executeCreateReader(pendingPayload);
    } catch (err) {
      setFeedback({
        type: "error",
        message:
          err instanceof ApiError ? err.message : UI_STRINGS.errors.unexpectedError,
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  function getDuplicateMatchLabel(match: ReaderDuplicateMatch): string {
    if (match.matched_email && match.matched_name_and_birth_date) {
      return r.duplicateMatchBoth;
    }
    if (match.matched_email) {
      return r.duplicateMatchEmail;
    }
    return r.duplicateMatchNameBirth;
  }

  function handleResetForm() {
    const freshToday = formatDateVN(getTodayIsoVN());
    setFullName("");
    setReaderTypeId("");
    setBirthDateText("");
    setAddress("");
    setEmail("");
    setCardCreatedText(freshToday);
    setSavedReader(null);
    setDuplicateModal(null);
    setFeedback(null);
    setTimeout(() => {
      fullNameRef.current?.focus();
    }, 0);
  }

  function handlePrintCard() {
    if (!savedReader) {
      return;
    }
    window.print();
  }

  function handleGoBack() {
    navigate(canSearchReaders ? "/readers" : "/");
  }

  const activeBanner: {
    type: "success" | "error";
    message: string;
    silentToast?: boolean;
  } | null = metadataError
    ? { type: "error", message: metadataError }
    : feedback;

  return (
    <>
      <div className="mx-auto max-w-3xl space-y-6 print:hidden">
        <PageHeader
          icon={<UserPlus className="h-5 w-5" aria-hidden="true" />}
          title={r.createTitle}
          subtitle={r.createSubtitle}
          actions={
            <Button
              id="butQuayLai"
              data-testid="butQuayLai"
              type="button"
              variant="outline"
              onClick={handleGoBack}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{UI_STRINGS.common.back}</span>
            </Button>
          }
        />

        {settings ? (
          <Alert variant="info">
            {r.policyHintCreate(
              settings.TuoiToiThieu,
              settings.TuoiToiDa,
              settings.ThoiHanThe
            )}
          </Alert>
        ) : null}

        <Card>
          <CardContent className="space-y-5 pt-6">
            {activeBanner ? (
              <Alert
                id="lblThongBao"
                data-testid="lblThongBao"
                variant={activeBanner.type}
                silentToast={activeBanner.silentToast}
              >
                {activeBanner.message}
              </Alert>
            ) : null}

            {/* System-computed Read-only Summary Row */}
            <dl className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4 sm:grid-cols-3">
              <div>
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {r.readerIdLabel}
                </dt>
                <dd
                  id="lblMaDocGia"
                  data-testid="lblMaDocGia"
                  className={
                    savedReader
                      ? "mt-1 text-sm font-semibold text-slate-900 tabular-nums"
                      : "mt-1 text-xs font-normal italic text-slate-500"
                  }
                >
                  {savedReader
                    ? savedReader.id
                    : UI_STRINGS.common.autoAssignedPlaceholder}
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
                  {computedExpiryDisplay}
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
                  {r.initialDebtZero}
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
                    disabled={isSubmitting || isLocked}
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      if (feedback?.type === "error") {
                        setFeedback(null);
                      }
                    }}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cboLoaiDocGia" required>{r.readerTypeLabel}</Label>
                  <Select
                    id="cboLoaiDocGia"
                    data-testid="cboLoaiDocGia"
                    disabled={isSubmitting || isLocked || isMetadataLoading || Boolean(metadataError)}
                    value={readerTypeId}
                    onChange={(e) => {
                      setReaderTypeId(e.target.value);
                      if (feedback?.type === "error") {
                        setFeedback(null);
                      }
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
                    disabled={isSubmitting || isLocked}
                    maxIso={todayIso}
                    value={birthDateText}
                    onChange={handleBirthDateChange}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="dtpNgayLapThe" required>{r.cardCreatedDateLabel}</Label>
                  <DatePickerVN
                    id="dtpNgayLapThe"
                    data-testid="dtpNgayLapThe"
                    disabled={isSubmitting || isLocked}
                    maxIso={todayIso}
                    value={cardCreatedText}
                    onChange={handleCardCreatedChange}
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
                    disabled={isSubmitting || isLocked}
                    value={email}
                    onChange={(e) => handleEmailChange(e.target.value)}
                    onBlur={handleEmailBlur}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>{r.computedAgeLabel}</Label>
                  <div
                    id="lblTuoiTinhDuoc"
                    data-testid="lblTuoiTinhDuoc"
                    className={
                      computedAgeInfo === null
                        ? "flex h-10 items-center rounded-lg border border-slate-200/80 bg-slate-50/70 px-3.5 text-xs italic text-slate-500"
                        : computedAgeInfo.valid
                          ? "flex h-10 items-center rounded-lg border border-[#BFE0D4] bg-[#ECF6F2]/60 px-3.5 text-xs font-semibold text-[#1B4D3E] tabular-nums"
                          : "flex h-10 items-center rounded-lg border border-red-200 bg-red-50/70 px-3.5 text-xs font-semibold text-red-700 tabular-nums"
                    }
                  >
                    {computedAgeInfo && settings
                      ? computedAgeInfo.valid
                        ? r.computedAgeValid(
                            computedAgeInfo.age,
                            settings.TuoiToiThieu,
                            settings.TuoiToiDa
                          )
                        : r.computedAgeInvalid(
                            computedAgeInfo.age,
                            settings.TuoiToiThieu,
                            settings.TuoiToiDa
                          )
                      : r.computedAgePlaceholder}
                  </div>
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="txtDiaChi" required>{r.addressLabel}</Label>
                  <Input
                    id="txtDiaChi"
                    data-testid="txtDiaChi"
                    type="text"
                    maxLength={205}
                    placeholder={r.addressPlaceholder}
                    disabled={isSubmitting || isLocked}
                    value={address}
                    onChange={(e) => {
                      setAddress(e.target.value);
                      if (feedback?.type === "error") {
                        setFeedback(null);
                      }
                    }}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 pt-5">
                <Button
                  id="butLamMoi"
                  data-testid="butLamMoi"
                  type="button"
                  variant="outline"
                  disabled={isSubmitting}
                  onClick={handleResetForm}
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>{UI_STRINGS.common.refresh}</span>
                </Button>
                <Button
                  id="butInThe"
                  data-testid="butInThe"
                  type="button"
                  variant="outline"
                  disabled={!savedReader}
                  title={!savedReader ? r.printCardBeforeSaveTooltip : undefined}
                  onClick={handlePrintCard}
                >
                  <Printer className="h-4 w-4" aria-hidden="true" />
                  <span>{r.printCardButton}</span>
                </Button>
                {savedReader && canBorrowBooks ? (
                  <Button
                    id="butChuyenMuonSach"
                    data-testid="butChuyenMuonSach"
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      navigate(`/circulation/borrows/new?readerId=${savedReader.id}`)
                    }
                  >
                    <BookUp className="h-4 w-4" aria-hidden="true" />
                    <span>{r.borrowNowAfterSaveButton}</span>
                  </Button>
                ) : null}
                <Button
                  id="butLapThe"
                  data-testid="butLapThe"
                  type="submit"
                  disabled={
                    isSubmitting ||
                    isLocked ||
                    isMetadataLoading ||
                    Boolean(metadataError)
                  }
                  title={
                    isSubmitting
                      ? undefined
                      : isLocked
                        ? r.cardAlreadyCreatedTooltip
                        : isMetadataLoading
                          ? UI_STRINGS.common.disabledReasons.loadingMetadata
                          : metadataError ?? undefined
                  }
                >
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  <span>{isSubmitting ? r.creatingButton : r.createSubmitButton}</span>
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Duplicate Reader Confirmation Dialog (`dlgCanhBaoTrungDocGia`) */}
      <AlertDialog
        open={duplicateModal !== null}
        onOpenChange={(open) => {
          if (!open) {
            handleCancelDuplicateModal();
          }
        }}
      >
        <AlertDialogContent
          id="dlgCanhBaoTrungDocGia"
          data-testid="dlgCanhBaoTrungDocGia"
          className="max-w-lg print:hidden"
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{r.duplicateModalTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {r.duplicateModalDescription}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {duplicateModal ? (
            <div className="space-y-2">
              <ul
                data-testid="lstDocGiaTrungLap"
                className="max-h-56 divide-y divide-amber-200/80 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50/75"
              >
                {duplicateModal.matches.map((match) => (
                  <li key={match.id} className="space-y-1 px-3.5 py-2.5 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-slate-900">
                        <span className="font-mono text-[#2D7A62] tabular-nums">
                          #{match.id}
                        </span>{" "}
                        – {match.full_name}
                      </span>
                      <Badge variant="warning">
                        {getDuplicateMatchLabel(match)}
                      </Badge>
                    </div>
                    <p className="text-xs text-slate-700 tabular-nums">
                      {r.birthDateLabel}: {formatDateVN(match.birth_date)} ·{" "}
                      {match.email}
                    </p>
                    <p className="text-xs text-slate-600 tabular-nums">
                      {r.readerTypeLabel}: {match.reader_type_name} ·{" "}
                      {r.cardExpiryDateLabel}: {formatDateVN(match.card_expiry_date)}
                    </p>
                  </li>
                ))}
              </ul>
              {duplicateModal.total > duplicateModal.matches.length ? (
                <p className="text-xs font-medium text-amber-800">
                  {r.duplicateMoreMatches(
                    formatIntegerVN(
                      duplicateModal.total - duplicateModal.matches.length
                    )
                  )}
                </p>
              ) : null}
            </div>
          ) : null}

          <AlertDialogFooter>
            <Button
              id="butHuyTrungDocGia"
              data-testid="butHuyTrungDocGia"
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={handleCancelDuplicateModal}
            >
              {r.duplicateCancelButton}
            </Button>
            <Button
              id="butXacNhanLapTheTrung"
              data-testid="butXacNhanLapTheTrung"
              type="button"
              disabled={isSubmitting}
              onClick={() => void handleConfirmDuplicateModal()}
            >
              {r.duplicateConfirmButton}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Browser Print View (BM1 — Reader Card) */}
      <ReaderCardPrintBM1 reader={savedReader} />
    </>
  );
}
