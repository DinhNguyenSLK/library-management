import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  BookCheck,
  BookCopy,
  BookMarked,
  BookOpen,
  BookUp,
  Search,
  Users,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { FUNCTION_IDS } from "@/constants/permissions";
import { UI_STRINGS } from "@/constants/ui-strings";
import { useAuth, type FlashMessage } from "@/features/auth/context/use-auth";
import { getDashboardSummaryApi } from "@/features/dashboard/api/dashboard-api";
import { formatIntegerVN } from "@/lib/formatters";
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

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["dashboard", "summary"],
    queryFn: getDashboardSummaryApi,
    retry: false,
  });

  const bannerMessage = flashMessage
    ? { variant: flashMessage.type, text: flashMessage.message }
    : isError
      ? {
          variant: "error" as const,
          text:
            error instanceof ApiError
              ? error.message
              : UI_STRINGS.errors.dashboardLoadFailed,
        }
      : null;

  const kpiCards = [
    {
      id: "kpiTotalReaders",
      label: UI_STRINGS.dashboard.kpi.totalReaders,
      value: data?.total_readers,
      icon: Users,
      accentClass: "bg-blue-50 text-[#1E3A5F]",
    },
    {
      id: "kpiCirculatingCopies",
      label: UI_STRINGS.dashboard.kpi.circulatingCopies,
      value: data?.circulating_copies,
      icon: BookCopy,
      accentClass: "bg-emerald-50 text-emerald-700",
    },
    {
      id: "kpiBorrowedCopies",
      label: UI_STRINGS.dashboard.kpi.borrowedCopies,
      value: data?.borrowed_copies,
      icon: BookMarked,
      accentClass: "bg-indigo-50 text-indigo-700",
    },
    {
      id: "kpiOverdueCopies",
      label: UI_STRINGS.dashboard.kpi.overdueCopies,
      value: data?.overdue_copies,
      icon: AlertTriangle,
      accentClass:
        (data?.overdue_copies ?? 0) > 0
          ? "bg-red-50 text-red-700"
          : "bg-slate-100 text-slate-600",
    },
  ];

  const shortcuts = [
    {
      id: "butLoiTatMuonSach",
      permission: FUNCTION_IDS.BORROW_BOOKS,
      to: "/circulation/borrows/new",
      label: UI_STRINGS.dashboard.shortcuts.borrowBook,
      description: UI_STRINGS.dashboard.shortcuts.borrowBookDesc,
      icon: BookUp,
    },
    {
      id: "butLoiTatTraSach",
      permission: FUNCTION_IDS.RETURN_BOOKS,
      to: "/circulation/returns/new",
      label: UI_STRINGS.dashboard.shortcuts.returnBook,
      description: UI_STRINGS.dashboard.shortcuts.returnBookDesc,
      icon: BookCheck,
    },
    {
      id: "butLoiTatTraCuuSach",
      permission: FUNCTION_IDS.SEARCH_BOOKS,
      to: "/books",
      label: UI_STRINGS.dashboard.shortcuts.searchBooks,
      description: UI_STRINGS.dashboard.shortcuts.searchBooksDesc,
      icon: BookOpen,
    },
    {
      id: "butLoiTatTraCuuDocGia",
      permission: FUNCTION_IDS.MANAGE_READERS,
      to: "/readers",
      label: UI_STRINGS.dashboard.shortcuts.searchReaders,
      description: UI_STRINGS.dashboard.shortcuts.searchReadersDesc,
      icon: Search,
    },
  ].filter((item) => hasPermission(item.permission));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          {UI_STRINGS.dashboard.pageTitle}
        </h1>
        <p className="text-sm text-slate-600">
          {UI_STRINGS.dashboard.welcomePrefix}{" "}
          <span className="font-semibold text-slate-900">{user?.full_name}</span> (
          {user?.group_name})
        </p>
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

      <section aria-labelledby="quick-stats-heading">
        <h2
          id="quick-stats-heading"
          className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-500"
        >
          {UI_STRINGS.dashboard.quickStatsTitle}
        </h2>
        <div
          id="lblThongKeNhanh"
          data-testid="lblThongKeNhanh"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          {kpiCards.map((card) => {
            const Icon = card.icon;
            return (
              <Card key={card.id} data-testid={card.id}>
                <CardContent className="flex items-center justify-between p-5">
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-slate-600">{card.label}</p>
                    <p className="tabular-nums text-3xl font-bold text-slate-900">
                      {isLoading ? "—" : formatIntegerVN(card.value ?? 0)}
                    </p>
                  </div>
                  <div
                    className={`flex h-11 w-11 items-center justify-center rounded-lg ${card.accentClass}`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="shortcuts-heading">
        <h2
          id="shortcuts-heading"
          className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-500"
        >
          {UI_STRINGS.dashboard.shortcutsTitle}
        </h2>
        {shortcuts.length === 0 ? (
          <Alert variant="info">{UI_STRINGS.dashboard.noShortcutsNote}</Alert>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {shortcuts.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  id={item.id}
                  data-testid={item.id}
                  type="button"
                  onClick={() => navigate(item.to)}
                  className="group flex flex-col items-start gap-3 rounded-lg border border-slate-200 bg-white p-5 text-left shadow-xs transition-all hover:border-[#1E3A5F] hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F] cursor-pointer"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#1E3A5F]/10 text-[#1E3A5F] transition-colors group-hover:bg-[#1E3A5F] group-hover:text-white">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <p className="font-semibold text-slate-900 group-hover:text-[#1E3A5F]">
                      {item.label}
                    </p>
                    <p className="text-xs text-slate-500">{item.description}</p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
