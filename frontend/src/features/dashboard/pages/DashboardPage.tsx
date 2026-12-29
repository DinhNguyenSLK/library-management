import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  BookCheck,
  BookCopy,
  BookMarked,
  BookOpen,
  BookUp,
  Search,
  ShieldAlert,
  Users,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FUNCTION_IDS } from "@/constants/permissions";
import { UI_STRINGS } from "@/constants/ui-strings";
import { useAuth, type FlashMessage } from "@/features/auth/context/use-auth";
import { getDashboardSummaryApi } from "@/features/dashboard/api/dashboard-api";
import { computeRoundedPercentages, formatIntegerVN } from "@/lib/formatters";
import { ApiError } from "@/lib/api-client";

interface LocationState {
  flash?: FlashMessage;
  clearBanner?: boolean;
}

/**
 * MH02 — Main Dashboard ("Màn hình Chính") matching Tables 5.4–5.5.
 */
export function DashboardPage() {
  const { user, hasPermission, refreshUser } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const locationState = location.state as LocationState | null;

  const [flashMessage, setFlashMessage] = useState<FlashMessage | null>(
    () => locationState?.flash ?? null
  );

  useEffect(() => {
    if (locationState?.clearBanner) {
      setFlashMessage(null);
      navigate(location.pathname, { replace: true, state: null });
      return;
    }
    if (locationState?.flash) {
      setFlashMessage(locationState.flash);
      if (locationState.flash.resyncPermissions) {
        void refreshUser();
      }
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, locationState, navigate, refreshUser]);

  const hasAnyAppPermission = (user?.permissions.length ?? 0) > 0;

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["dashboard", "summary"],
    queryFn: getDashboardSummaryApi,
    enabled: hasAnyAppPermission,
    retry: false,
  });

  const bannerMessage = flashMessage
    ? { variant: flashMessage.type, text: flashMessage.message }
    : hasAnyAppPermission && isError
      ? {
          variant: "error" as const,
          text:
            error instanceof ApiError
              ? error.message
              : UI_STRINGS.errors.dashboardLoadFailed,
        }
      : null;

  const circulating = data?.circulating_copies ?? 0;
  const borrowed = data?.borrowed_copies ?? 0;
  const overdue = data?.overdue_copies ?? 0;
  const available = Math.max(0, circulating - borrowed);
  const onTimeBorrowed = Math.max(0, borrowed - overdue);

  const [availablePct, onTimePct, overdueOfCirculatingPct] =
    computeRoundedPercentages([available, onTimeBorrowed, overdue]);
  const borrowedPct = onTimePct + overdueOfCirculatingPct;
  const overdueOfBorrowedPct =
    borrowed > 0 ? Math.min(100, Math.round((overdue / borrowed) * 100)) : 0;

  // SVG Donut ring metrics (r = 54 -> circumference ≈ 339.29)
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const onTimeArc = circulating > 0 ? (onTimeBorrowed / circulating) * circumference : 0;
  const overdueArc = circulating > 0 ? (overdue / circulating) * circumference : 0;

  const d = UI_STRINGS.dashboard;

  const kpiCards = [
    {
      id: "kpiTotalReaders",
      label: d.kpi.totalReaders,
      hint: d.kpiActiveReadersHint,
      value: data?.total_readers,
      icon: Users,
      iconTileClass: "border-[#BFE0D4] bg-[#ECF6F2] text-[#2D7A62]",
      valueClass: "text-slate-900",
      to: hasPermission(FUNCTION_IDS.MANAGE_READERS) ? "/readers" : null,
    },
    {
      id: "kpiCirculatingCopies",
      label: d.kpi.circulatingCopies,
      hint: d.kpiCirculatingHint,
      value: data?.circulating_copies,
      icon: BookCopy,
      iconTileClass: "border-emerald-200/80 bg-emerald-50 text-emerald-700",
      valueClass: "text-slate-900",
      to: hasPermission(FUNCTION_IDS.SEARCH_BOOKS) ? "/books" : null,
    },
    {
      id: "kpiBorrowedCopies",
      label: d.kpi.borrowedCopies,
      hint: d.kpiBorrowedHint,
      value: data?.borrowed_copies,
      icon: BookMarked,
      iconTileClass: "border-sky-200/80 bg-sky-50 text-sky-700",
      valueClass: "text-slate-900",
      to: hasPermission(FUNCTION_IDS.SEARCH_BOOKS)
        ? `/books?status=${encodeURIComponent(UI_STRINGS.bookCopyStatus.borrowed)}`
        : null,
    },
    {
      id: "kpiOverdueCopies",
      label: d.kpi.overdueCopies,
      hint: overdue > 0 ? d.kpiOverdueAlert : d.kpiOverdueClean,
      value: data?.overdue_copies,
      icon: AlertTriangle,
      iconTileClass:
        overdue > 0
          ? "border-red-200/90 bg-red-50 text-red-600"
          : "border-slate-200 bg-slate-100/80 text-slate-500",
      valueClass: overdue > 0 ? "text-red-700" : "text-slate-900",
      to: hasPermission(FUNCTION_IDS.GENERATE_REPORTS) ? "/reports/overdue-books" : null,
    },
  ];

  const shortcuts = [
    {
      id: "butLoiTatMuonSach",
      permission: FUNCTION_IDS.BORROW_BOOKS,
      to: "/circulation/borrows/new",
      label: d.shortcuts.borrowBook,
      description: d.shortcuts.borrowBookDesc,
      hotkey: d.hotkeyHints.borrow,
      icon: BookUp,
    },
    {
      id: "butLoiTatTraSach",
      permission: FUNCTION_IDS.RETURN_BOOKS,
      to: "/circulation/returns/new",
      label: d.shortcuts.returnBook,
      description: d.shortcuts.returnBookDesc,
      hotkey: d.hotkeyHints.return,
      icon: BookCheck,
    },
    {
      id: "butLoiTatTraCuuSach",
      permission: FUNCTION_IDS.SEARCH_BOOKS,
      to: "/books",
      label: d.shortcuts.searchBooks,
      description: d.shortcuts.searchBooksDesc,
      hotkey: d.hotkeyHints.books,
      icon: BookOpen,
    },
    {
      id: "butLoiTatTraCuuDocGia",
      permission: FUNCTION_IDS.MANAGE_READERS,
      to: "/readers",
      label: d.shortcuts.searchReaders,
      description: d.shortcuts.searchReadersDesc,
      hotkey: d.hotkeyHints.readers,
      icon: Search,
    },
  ].filter((item) => hasPermission(item.permission));

  const distributionRows = [
    {
      label: d.circulationAvailableLabel,
      count: available,
      pct: availablePct,
      barColor: "bg-[#9BD2BE]",
      dotColor: "bg-[#9BD2BE]",
    },
    {
      label: d.circulationOnTimeLabel,
      count: onTimeBorrowed,
      pct: onTimePct,
      barColor: "bg-[#2D7A62]",
      dotColor: "bg-[#2D7A62]",
    },
    {
      label: d.circulationOverdueLabel,
      count: overdue,
      pct: overdueOfCirculatingPct,
      barColor: "bg-red-500",
      dotColor: "bg-red-500",
    },
  ];

  return (
    <div className="space-y-7">
      {/* Greeting Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {d.pageTitle}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
            <span>
              {d.welcomePrefix}{" "}
              <span className="font-semibold text-slate-800">{user?.full_name}</span>
            </span>
            {user?.group_name ? (
              <Badge
                variant="secondary"
                className="border-[#BFE0D4] bg-[#ECF6F2] text-[#1B4D3E]"
              >
                {user.group_name}
              </Badge>
            ) : null}
          </div>
        </div>
      </div>

      {bannerMessage ? (
        <Alert
          id="lblThongBao"
          data-testid="lblThongBao"
          variant={bannerMessage.variant}
        >
          {bannerMessage.text}
        </Alert>
      ) : null}

      {!hasAnyAppPermission ? (
        <Card data-testid="cardChuaPhanQuyen">
          <CardContent className="flex flex-col items-center justify-center gap-3 py-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#BFE0D4] bg-[#ECF6F2] text-[#2D7A62]">
              <ShieldAlert className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="max-w-md space-y-1">
              <h2 className="text-base font-semibold text-slate-900">
                {d.noPermissionsTitle}
              </h2>
              <p className="text-sm leading-relaxed text-slate-600">
                {d.noPermissionsNote}
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* 4 KPI Metric Cards (`lblThongKeNhanh`) */}
          <section aria-labelledby="quick-stats-heading" className="space-y-3">
            <h2
              id="quick-stats-heading"
              className="text-xs font-semibold uppercase tracking-wider text-slate-500"
            >
              {d.quickStatsTitle}
            </h2>
            <div
              id="lblThongKeNhanh"
              data-testid="lblThongKeNhanh"
              className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
            >
              {kpiCards.map((card) => {
                const Icon = card.icon;
                const destination = card.to;
                const isInteractive = Boolean(destination);
                return (
                  <Card
                    key={card.id}
                    data-testid={card.id}
                    role={isInteractive ? "button" : undefined}
                    tabIndex={isInteractive ? 0 : undefined}
                    title={isInteractive ? d.kpiClickHint : undefined}
                    onClick={destination ? () => navigate(destination) : undefined}
                    onKeyDown={
                      destination
                        ? (event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              navigate(destination);
                            }
                          }
                        : undefined
                    }
                    className={
                      isInteractive
                        ? "flat-card-interactive group cursor-pointer hover:border-[#2D7A62]/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D7A62]/40"
                        : undefined
                    }
                  >
                    <CardContent className="p-5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1.5 min-w-0">
                          <p className="text-[13px] font-medium text-slate-500">
                            {card.label}
                          </p>
                          <p
                            className={`tabular-nums text-3xl font-bold tracking-tight ${card.valueClass}`}
                          >
                            {isLoading ? "—" : formatIntegerVN(card.value ?? 0)}
                          </p>
                        </div>
                        <div
                          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${card.iconTileClass}`}
                        >
                          <Icon className="h-5 w-5" aria-hidden="true" />
                        </div>
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-500">
                        <span className="truncate">{card.hint}</span>
                        {isInteractive ? (
                          <ArrowRight
                            className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-[#2D7A62]"
                            aria-hidden="true"
                          />
                        ) : null}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </section>

          {/* Pure-UI Book Circulation Overview + Quick Shortcuts Grid (aligned top & bottom edges) */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            {/* Circulation Overview Column */}
            <section
              aria-labelledby="circulation-overview-heading"
              className="flex flex-col space-y-3 xl:col-span-5"
            >
              <h2
                id="circulation-overview-heading"
                className="text-xs font-semibold uppercase tracking-wider text-slate-500"
              >
                {d.circulationOverviewEyebrow}
              </h2>
              <Card className="flex flex-1 flex-col">
                <CardHeader className="border-b border-slate-100 pb-4">
                  <CardTitle>{d.circulationOverviewTitle}</CardTitle>
                  <CardDescription>{d.circulationOverviewSubtitle}</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-1 items-center pt-6">
                  {!isLoading && circulating === 0 ? (
                    <div className="flex w-full flex-col items-center justify-center py-8 text-center">
                      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                        <BookCopy className="h-6 w-6" aria-hidden="true" />
                      </div>
                      <p className="mt-3 text-sm text-slate-500">
                        {d.circulationNoCopiesNote}
                      </p>
                    </div>
                  ) : (
                    <div className="flex w-full flex-col items-center gap-4 sm:flex-row sm:items-center">
                      {/* Pure SVG Ring Chart — 1:1 color parity with legend */}
                      <div className="relative flex h-36 w-36 shrink-0 items-center justify-center">
                        <svg
                          viewBox="0 0 136 136"
                          className="h-full w-full -rotate-90"
                          aria-hidden="true"
                        >
                          {/* Available / Base track matching #9BD2BE legend */}
                          <circle
                            cx="68"
                            cy="68"
                            r={radius}
                            fill="none"
                            stroke="#9BD2BE"
                            strokeWidth="11"
                          />
                          {/* On-time borrowed arc */}
                          {onTimeArc > 0 ? (
                            <circle
                              cx="68"
                              cy="68"
                              r={radius}
                              fill="none"
                              stroke="#2D7A62"
                              strokeWidth="11"
                              strokeLinecap="butt"
                              strokeDasharray={`${onTimeArc} ${circumference}`}
                              strokeDashoffset={0}
                            />
                          ) : null}
                          {/* Overdue arc */}
                          {overdueArc > 0 ? (
                            <circle
                              cx="68"
                              cy="68"
                              r={radius}
                              fill="none"
                              stroke="#EF4444"
                              strokeWidth="11"
                              strokeLinecap="butt"
                              strokeDasharray={`${overdueArc} ${circumference}`}
                              strokeDashoffset={-onTimeArc}
                            />
                          ) : null}
                        </svg>
                        <div className="absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
                          <span className="tabular-nums text-2xl font-bold leading-none text-slate-900">
                            {isLoading ? "—" : `${borrowedPct}%`}
                          </span>
                          <span className="mt-1 max-w-[78px] text-[10px] font-medium leading-tight text-slate-500">
                            {d.circulationUtilizationLabel}
                          </span>
                        </div>
                      </div>

                      {/* Progress Breakdown Bars */}
                      <div className="w-full min-w-0 flex-1 space-y-3.5">
                        {distributionRows.map((row) => (
                          <div key={row.label} className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="flex min-w-0 items-center gap-1.5 font-medium text-slate-700">
                                <span
                                  className={`h-2 w-2 shrink-0 rounded-full ${row.dotColor}`}
                                  aria-hidden="true"
                                />
                                <span className="truncate">{row.label}</span>
                              </span>
                              <span className="shrink-0 whitespace-nowrap tabular-nums font-semibold text-slate-900">
                                {isLoading ? "—" : formatIntegerVN(row.count)}{" "}
                                <span className="font-normal text-slate-500">
                                  ({isLoading ? "—" : `${row.pct}%`})
                                </span>
                              </span>
                            </div>
                            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${row.barColor}`}
                                style={{ width: isLoading ? "0%" : `${row.pct}%` }}
                              />
                            </div>
                          </div>
                        ))}

                        {borrowed > 0 ? (
                          <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs">
                            <span className="text-slate-600">
                              {d.circulationOverdueShareLabel}
                            </span>
                            <span
                              className={`tabular-nums font-semibold ${
                                overdue > 0 ? "text-red-600" : "text-[#2D7A62]"
                              }`}
                            >
                              {overdueOfBorrowedPct}%
                            </span>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </section>

            {/* Permission-Gated Quick Shortcuts */}
            <section
              aria-labelledby="shortcuts-heading"
              className="flex flex-col space-y-3 xl:col-span-7"
            >
              <h2
                id="shortcuts-heading"
                className="text-xs font-semibold uppercase tracking-wider text-slate-500"
              >
                {d.shortcutsTitle}
              </h2>
              {shortcuts.length === 0 ? (
                <Alert variant="info">{d.noShortcutsNote}</Alert>
              ) : (
                <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
                  {shortcuts.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        id={item.id}
                        data-testid={item.id}
                        type="button"
                        onClick={() => navigate(item.to)}
                        className="flat-card-interactive group flex flex-col justify-between gap-4 rounded-xl border border-slate-200/90 bg-white p-5 text-left hover:border-[#2D7A62]/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D7A62]/40 cursor-pointer"
                      >
                        <div className="flex w-full items-start justify-between gap-3">
                          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#BFE0D4] bg-[#ECF6F2] text-[#2D7A62] transition-colors group-hover:border-[#2D7A62] group-hover:bg-[#2D7A62] group-hover:text-white">
                            <Icon className="h-5 w-5" aria-hidden="true" />
                          </div>
                          <div className="flex items-center gap-2">
                            <kbd className="hidden rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-500 sm:inline-block">
                              {item.hotkey}
                            </kbd>
                            <ArrowRight
                              className="h-4 w-4 text-slate-400 transition-all group-hover:translate-x-0.5 group-hover:text-[#2D7A62]"
                              aria-hidden="true"
                            />
                          </div>
                        </div>
                        <div className="space-y-1">
                          <p className="text-[15px] font-semibold text-slate-900 transition-colors group-hover:text-[#1B4D3E]">
                            {item.label}
                          </p>
                          <p className="text-xs leading-relaxed text-slate-600">
                            {item.description}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
