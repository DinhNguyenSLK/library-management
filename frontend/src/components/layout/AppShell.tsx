import { useEffect, useMemo, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Home,
  KeyRound,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FUNCTION_IDS } from "@/constants/permissions";
import { UI_STRINGS } from "@/constants/ui-strings";
import { useAuth } from "@/features/auth/context/use-auth";
import { clearReturnFlowState } from "@/features/circulation/lib/return-draft";
import { cn } from "@/lib/utils";

interface NavSubItem {
  label: string;
  to: string;
  permission: number;
}

interface NavGroupConfig {
  id: string;
  label: string;
  icon: LucideIcon;
  activePrefixes: readonly string[];
  permissions: readonly number[];
  items: readonly NavSubItem[];
}

const NAV_GROUPS: readonly NavGroupConfig[] = [
  {
    id: "mnuQuanLyDocGia",
    label: UI_STRINGS.nav.readersGroup,
    icon: Users,
    activePrefixes: ["/readers"],
    permissions: [
      FUNCTION_IDS.CREATE_READER,
      FUNCTION_IDS.RENEW_READER,
      FUNCTION_IDS.MANAGE_READERS,
    ],
    items: [
      {
        label: UI_STRINGS.nav.readersSearch,
        to: "/readers",
        permission: FUNCTION_IDS.MANAGE_READERS,
      },
      {
        label: UI_STRINGS.nav.readersCreate,
        to: "/readers/new",
        permission: FUNCTION_IDS.CREATE_READER,
      },
      {
        label: UI_STRINGS.nav.readersRenew,
        to: "/readers/renew",
        permission: FUNCTION_IDS.RENEW_READER,
      },
    ],
  },
  {
    id: "mnuQuanLySach",
    label: UI_STRINGS.nav.booksGroup,
    icon: BookOpen,
    activePrefixes: ["/books"],
    permissions: [FUNCTION_IDS.RECEIVE_BOOKS, FUNCTION_IDS.SEARCH_BOOKS],
    items: [
      {
        label: UI_STRINGS.nav.booksSearch,
        to: "/books",
        permission: FUNCTION_IDS.SEARCH_BOOKS,
      },
      {
        label: UI_STRINGS.nav.booksAddTitle,
        to: "/books/titles/new",
        permission: FUNCTION_IDS.RECEIVE_BOOKS,
      },
      {
        label: UI_STRINGS.nav.booksCreateReceipt,
        to: "/books/receipts/new",
        permission: FUNCTION_IDS.RECEIVE_BOOKS,
      },
    ],
  },
  {
    id: "mnuMuonTraThuPhat",
    label: UI_STRINGS.nav.circulationGroup,
    icon: ArrowLeftRight,
    activePrefixes: ["/circulation"],
    permissions: [
      FUNCTION_IDS.BORROW_BOOKS,
      FUNCTION_IDS.RETURN_BOOKS,
      FUNCTION_IDS.COLLECT_FINES,
    ],
    items: [
      {
        label: UI_STRINGS.nav.circulationBorrow,
        to: "/circulation/borrows/new",
        permission: FUNCTION_IDS.BORROW_BOOKS,
      },
      {
        label: UI_STRINGS.nav.circulationReturn,
        to: "/circulation/returns/new",
        permission: FUNCTION_IDS.RETURN_BOOKS,
      },
      {
        label: UI_STRINGS.nav.circulationFine,
        to: "/circulation/fines/new",
        permission: FUNCTION_IDS.COLLECT_FINES,
      },
    ],
  },
  {
    id: "mnuBaoCao",
    label: UI_STRINGS.nav.reportsGroup,
    icon: BarChart3,
    activePrefixes: ["/reports"],
    permissions: [FUNCTION_IDS.GENERATE_REPORTS],
    items: [
      {
        label: UI_STRINGS.nav.reportsBorrowsByGenre,
        to: "/reports/borrows-by-genre",
        permission: FUNCTION_IDS.GENERATE_REPORTS,
      },
      {
        label: UI_STRINGS.nav.reportsOverdueBooks,
        to: "/reports/overdue-books",
        permission: FUNCTION_IDS.GENERATE_REPORTS,
      },
    ],
  },
  {
    id: "mnuQuiDinh",
    label: UI_STRINGS.nav.settingsGroup,
    icon: SlidersHorizontal,
    activePrefixes: ["/settings"],
    permissions: [FUNCTION_IDS.CHANGE_REGULATIONS],
    items: [
      {
        label: UI_STRINGS.nav.settingsParameters,
        to: "/settings/parameters",
        permission: FUNCTION_IDS.CHANGE_REGULATIONS,
      },
      {
        label: UI_STRINGS.nav.settingsReaderTypes,
        to: "/settings/reader-types",
        permission: FUNCTION_IDS.CHANGE_REGULATIONS,
      },
      {
        label: UI_STRINGS.nav.settingsGenres,
        to: "/settings/genres",
        permission: FUNCTION_IDS.CHANGE_REGULATIONS,
      },
      {
        label: UI_STRINGS.nav.settingsAuthors,
        to: "/settings/authors",
        permission: FUNCTION_IDS.CHANGE_REGULATIONS,
      },
    ],
  },
  {
    id: "mnuTaiKhoanPhanQuyen",
    label: UI_STRINGS.nav.adminGroup,
    icon: ShieldCheck,
    activePrefixes: ["/admin"],
    permissions: [FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC],
    items: [
      {
        label: UI_STRINGS.nav.adminAccounts,
        to: "/admin/accounts",
        permission: FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC,
      },
      {
        label: UI_STRINGS.nav.adminGroups,
        to: "/admin/groups",
        permission: FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC,
      },
    ],
  },
];

function getInitials(fullName?: string): string {
  if (!fullName) {
    return "NV";
  }
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return "NV";
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function resolveBreadcrumbs(pathname: string): {
  group?: string;
  parent?: string;
  page: string;
} {
  if (pathname === "/") {
    return { page: UI_STRINGS.nav.home };
  }
  if (pathname === "/change-password") {
    return {
      group: UI_STRINGS.nav.accountSectionTitle,
      page: UI_STRINGS.changePassword.pageTitle,
    };
  }
  if (pathname.startsWith("/readers")) {
    const group = UI_STRINGS.nav.readersGroup;
    if (pathname === "/readers") return { group, page: UI_STRINGS.readers.searchTitle };
    if (pathname === "/readers/new") return { group, page: UI_STRINGS.readers.createTitle };
    if (pathname === "/readers/renew") return { group, page: UI_STRINGS.readers.renewTitle };
    if (pathname.endsWith("/edit")) {
      return {
        group,
        parent: UI_STRINGS.readers.searchTitle,
        page: UI_STRINGS.readers.editTitle,
      };
    }
    if (pathname.endsWith("/delete")) {
      return {
        group,
        parent: UI_STRINGS.readers.searchTitle,
        page: UI_STRINGS.readers.deleteTitle,
      };
    }
    return { group, page: UI_STRINGS.readers.searchTitle };
  }
  if (pathname.startsWith("/books")) {
    const group = UI_STRINGS.nav.booksGroup;
    if (pathname === "/books") return { group, page: UI_STRINGS.books.searchTitle };
    if (pathname === "/books/titles/new") return { group, page: UI_STRINGS.books.addTitlePageTitle };
    if (pathname === "/books/receipts/new") return { group, page: UI_STRINGS.books.createReceiptPageTitle };
    if (pathname.endsWith("/retire")) {
      return {
        group,
        parent: UI_STRINGS.books.searchTitle,
        page: UI_STRINGS.books.retireTitle,
      };
    }
    return { group, page: UI_STRINGS.books.searchTitle };
  }
  if (pathname.startsWith("/circulation")) {
    const group = UI_STRINGS.nav.circulationGroup;
    if (pathname === "/circulation/borrows/new") return { group, page: UI_STRINGS.circulation.borrowTitle };
    if (pathname === "/circulation/returns/new") return { group, page: UI_STRINGS.circulation.returnTitle };
    if (pathname === "/circulation/fines/new") return { group, page: UI_STRINGS.circulation.fineTitle };
    return {
      group,
      parent: UI_STRINGS.circulation.returnTitle,
      page: UI_STRINGS.circulation.lossFormTitle,
    };
  }
  if (pathname.startsWith("/reports")) {
    const group = UI_STRINGS.nav.reportsGroup;
    if (pathname === "/reports/borrows-by-genre") {
      return { group, page: UI_STRINGS.reports.genreReportTitle };
    }
    return { group, page: UI_STRINGS.reports.overdueReportTitle };
  }
  if (pathname.startsWith("/settings")) {
    const group = UI_STRINGS.nav.settingsGroup;
    if (pathname === "/settings/parameters") return { group, page: UI_STRINGS.settingsParams.pageTitle };
    if (pathname.startsWith("/settings/reader-types")) {
      if (pathname.endsWith("/edit")) {
        return {
          group,
          parent: UI_STRINGS.catalogs.readerTypes.listTitle,
          page: UI_STRINGS.catalogs.readerTypes.editTitle,
        };
      }
      if (pathname.endsWith("/delete")) {
        return {
          group,
          parent: UI_STRINGS.catalogs.readerTypes.listTitle,
          page: UI_STRINGS.catalogs.readerTypes.deleteTitle,
        };
      }
      return { group, page: UI_STRINGS.catalogs.readerTypes.listTitle };
    }
    if (pathname.startsWith("/settings/genres")) {
      if (pathname.endsWith("/edit")) {
        return {
          group,
          parent: UI_STRINGS.catalogs.genres.listTitle,
          page: UI_STRINGS.catalogs.genres.editTitle,
        };
      }
      if (pathname.endsWith("/delete")) {
        return {
          group,
          parent: UI_STRINGS.catalogs.genres.listTitle,
          page: UI_STRINGS.catalogs.genres.deleteTitle,
        };
      }
      return { group, page: UI_STRINGS.catalogs.genres.listTitle };
    }
    if (pathname.startsWith("/settings/authors")) {
      if (pathname.endsWith("/edit")) {
        return {
          group,
          parent: UI_STRINGS.catalogs.authors.listTitle,
          page: UI_STRINGS.catalogs.authors.editTitle,
        };
      }
      if (pathname.endsWith("/delete")) {
        return {
          group,
          parent: UI_STRINGS.catalogs.authors.listTitle,
          page: UI_STRINGS.catalogs.authors.deleteTitle,
        };
      }
      return { group, page: UI_STRINGS.catalogs.authors.listTitle };
    }
    return { group, page: UI_STRINGS.settingsParams.pageTitle };
  }
  if (pathname.startsWith("/admin")) {
    const group = UI_STRINGS.nav.adminGroup;
    if (pathname.startsWith("/admin/accounts")) {
      if (pathname === "/admin/accounts/new") {
        return {
          group,
          parent: UI_STRINGS.accounts.listTitle,
          page: UI_STRINGS.accounts.createTitle,
        };
      }
      if (pathname.endsWith("/edit")) {
        return {
          group,
          parent: UI_STRINGS.accounts.listTitle,
          page: UI_STRINGS.accounts.editTitle,
        };
      }
      if (pathname.endsWith("/delete")) {
        return {
          group,
          parent: UI_STRINGS.accounts.listTitle,
          page: UI_STRINGS.accounts.deleteTitle,
        };
      }
      return { group, page: UI_STRINGS.accounts.listTitle };
    }
    if (pathname.startsWith("/admin/groups")) {
      if (pathname === "/admin/groups/new") {
        return {
          group,
          parent: UI_STRINGS.groups.listTitle,
          page: UI_STRINGS.groups.createTitle,
        };
      }
      if (pathname.endsWith("/permissions")) {
        return {
          group,
          parent: UI_STRINGS.groups.listTitle,
          page: UI_STRINGS.groups.permissionsTitle,
        };
      }
      if (pathname.endsWith("/delete")) {
        return {
          group,
          parent: UI_STRINGS.groups.listTitle,
          page: UI_STRINGS.groups.deleteTitle,
        };
      }
      return { group, page: UI_STRINGS.groups.listTitle };
    }
  }
  return { page: UI_STRINGS.nav.home };
}

function isSubRouteActive(pathname: string, target: string): boolean {
  if (pathname === target) {
    return true;
  }
  if (target === "/readers" && /^\/readers\/\d+\/(edit|delete)$/.test(pathname)) {
    return true;
  }
  if (target === "/books" && /^\/books\/\d+\/retire$/.test(pathname)) {
    return true;
  }
  if (
    target === "/circulation/returns/new" &&
    (pathname === "/circulation/returns/loss-form" ||
      pathname.startsWith("/circulation/loss-records/"))
  ) {
    return true;
  }
  if (
    (target === "/settings/reader-types" ||
      target === "/settings/genres" ||
      target === "/settings/authors" ||
      target === "/admin/accounts" ||
      target === "/admin/groups") &&
    pathname.startsWith(`${target}/`)
  ) {
    return true;
  }
  return false;
}

/**
 * Persistent Clean Minimalism / Flat 2.0 application shell with Forest Emerald vertical sidebar
 * and minimal top utility bar shared across MH02–MH36 (Table 5.4).
 * Automatically hidden during `@media print` (`print:hidden`).
 */
export function AppShell() {
  const { user, logout, hasPermission, hasAnyPermission } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const activeGroupId = useMemo(
    () =>
      NAV_GROUPS.find((group) =>
        group.activePrefixes.some((prefix) => location.pathname.startsWith(prefix))
      )?.id ?? null,
    [location.pathname]
  );

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(() =>
    activeGroupId ? { [activeGroupId]: true } : {}
  );

  useEffect(() => {
    if (activeGroupId) {
      setExpandedGroups((prev) =>
        prev[activeGroupId] ? prev : { ...prev, [activeGroupId]: true }
      );
    }
  }, [activeGroupId]);

  useEffect(() => {
    setMobileDrawerOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (
      !location.pathname.startsWith("/circulation/returns") &&
      !location.pathname.startsWith("/circulation/loss-records/")
    ) {
      clearReturnFlowState();
    }
  }, [location.pathname]);

  const visibleNavGroups = useMemo(
    () =>
      NAV_GROUPS.filter((group) => hasAnyPermission(group.permissions))
        .map((group) => ({
          ...group,
          visibleItems: group.items.filter((item) => hasPermission(item.permission)),
        }))
        .filter((group) => group.visibleItems.length > 0),
    [hasAnyPermission, hasPermission]
  );

  const isHomeActive = location.pathname === "/";
  const isChangePasswordActive = location.pathname === "/change-password";
  const breadcrumbs = useMemo(
    () => resolveBreadcrumbs(location.pathname),
    [location.pathname]
  );
  const userInitials = useMemo(() => getInitials(user?.full_name), [user?.full_name]);

  useEffect(() => {
    document.title = `${breadcrumbs.page} — ${UI_STRINGS.app.shortTitle}`;
  }, [breadcrumbs.page]);

  useEffect(() => {
    function handleGlobalHotkeys(event: KeyboardEvent) {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
      }
      if (logoutOpen) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target.isContentEditable
        ) {
          return;
        }
      }
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) {
        return;
      }

      const key = event.key.toLowerCase();
      let destination: string | null = null;
      if (key === "1") {
        destination = "/";
      } else if (key === "m" && hasPermission(FUNCTION_IDS.BORROW_BOOKS)) {
        destination = "/circulation/borrows/new";
      } else if (key === "t" && hasPermission(FUNCTION_IDS.RETURN_BOOKS)) {
        destination = "/circulation/returns/new";
      } else if (key === "p" && hasPermission(FUNCTION_IDS.COLLECT_FINES)) {
        destination = "/circulation/fines/new";
      } else if (key === "s" && hasPermission(FUNCTION_IDS.SEARCH_BOOKS)) {
        destination = "/books";
      } else if (key === "d" && hasPermission(FUNCTION_IDS.MANAGE_READERS)) {
        destination = "/readers";
      }

      if (destination && destination !== location.pathname) {
        event.preventDefault();
        navigate(destination);
      }
    }

    window.addEventListener("keydown", handleGlobalHotkeys);
    return () => window.removeEventListener("keydown", handleGlobalHotkeys);
  }, [hasPermission, location.pathname, logoutOpen, navigate]);

  function handleHomeClick() {
    void queryClient.invalidateQueries({ queryKey: ["dashboard", "summary"] });
    navigate("/", { state: { clearBanner: true } });
    setMobileDrawerOpen(false);
  }

  function handleNavigate(to: string) {
    navigate(to);
    setMobileDrawerOpen(false);
  }

  function toggleGroup(groupId: string) {
    setExpandedGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId],
    }));
  }

  async function handleConfirmLogout() {
    if (isLoggingOut) {
      return;
    }
    setIsLoggingOut(true);
    try {
      await logout();
    } finally {
      setIsLoggingOut(false);
      setLogoutOpen(false);
    }
  }

  function renderSidebarContent(mode: "desktop" | "mobile") {
    const isRail = mode === "desktop" && sidebarCollapsed;
    const includeControlIds = mode === "desktop";

    return (
      <div className="flex h-full flex-col bg-gradient-to-b from-[#2E7E65] via-[#2B765F] to-[#23624F] text-white">
        {/* Brand Header */}
        <div
          className={cn(
            "flex h-16 shrink-0 items-center border-b border-white/12 px-3.5",
            isRail ? "justify-center" : "justify-between gap-2"
          )}
        >
          <button
            type="button"
            onClick={handleHomeClick}
            title={UI_STRINGS.app.shortTitle}
            className={cn(
              "flex items-center gap-3 rounded-xl p-1.5 text-left transition-colors hover:bg-white/10 cursor-pointer min-w-0",
              isRail && "justify-center"
            )}
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25 shadow-xs">
              <BookOpen className="h-5 w-5 text-white" aria-hidden="true" />
            </div>
            {!isRail ? (
              <div className="min-w-0">
                <p className="truncate text-sm font-bold tracking-tight text-white">
                  {UI_STRINGS.app.shortTitle}
                </p>
                <p className="truncate text-[11px] font-medium text-emerald-100/80">
                  {UI_STRINGS.app.systemTagline}
                </p>
              </div>
            ) : null}
          </button>

          {mode === "desktop" && !isRail ? (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              aria-label={UI_STRINGS.nav.collapseSidebarAria}
              title={UI_STRINGS.nav.collapseSidebarAria}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-emerald-100/80 transition-colors hover:bg-white/12 hover:text-white cursor-pointer"
            >
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}

          {mode === "mobile" ? (
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(false)}
              aria-label={UI_STRINGS.nav.closeMobileMenuAria}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-emerald-100/85 transition-colors hover:bg-white/12 hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {/* Expand rail button when collapsed — clearly visually separated from module nav */}
        {isRail ? (
          <div className="mx-3 flex justify-center border-b border-white/14 py-3">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label={UI_STRINGS.nav.expandSidebarAria}
              title={UI_STRINGS.nav.expandSidebarAria}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/20 bg-white/10 text-emerald-50 transition-colors hover:bg-white/20 hover:text-white cursor-pointer"
            >
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {/* Vertical Navigation */}
        <nav
          aria-label={mode === "desktop" ? UI_STRINGS.nav.primaryNavAria : undefined}
          className="sidebar-scroll flex-1 space-y-1.5 overflow-y-auto px-3 py-4"
        >
          {/* Home Link (`mnuTrangChu`) */}
          <button
            id={includeControlIds ? "mnuTrangChu" : undefined}
            data-testid={includeControlIds ? "mnuTrangChu" : undefined}
            type="button"
            onClick={handleHomeClick}
            title={isRail ? UI_STRINGS.nav.home : undefined}
            className={cn(
              "group flex w-full items-center rounded-xl text-sm font-medium transition-all cursor-pointer",
              isRail ? "justify-center p-2.5" : "justify-between gap-3 px-3 py-2.5",
              isHomeActive
                ? "bg-white/16 text-white font-semibold ring-1 ring-white/15 shadow-xs"
                : "text-emerald-50/85 hover:bg-white/10 hover:text-white"
            )}
          >
            <span className="flex items-center gap-3 min-w-0">
              <Home className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
              {!isRail ? <span className="truncate">{UI_STRINGS.nav.home}</span> : null}
            </span>
            {!isRail && isHomeActive ? (
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.65)]"
                aria-hidden="true"
              />
            ) : null}
          </button>

          {/* Permission-Driven Module Groups */}
          {visibleNavGroups.map((group) => {
            const Icon = group.icon;
            const isGroupActive = group.id === activeGroupId;
            const isExpanded = Boolean(expandedGroups[group.id]);

            if (isRail) {
              return (
                <DropdownMenu key={group.id}>
                  <DropdownMenuTrigger asChild>
                    <button
                      id={includeControlIds ? group.id : undefined}
                      data-testid={includeControlIds ? group.id : undefined}
                      type="button"
                      title={group.label}
                      aria-label={group.label}
                      className={cn(
                        "flex w-full items-center justify-center rounded-xl p-2.5 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60",
                        isGroupActive
                          ? "bg-white/18 text-white ring-1 ring-white/20"
                          : "text-emerald-50/85 hover:bg-white/10 hover:text-white"
                      )}
                    >
                      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent side="right" align="start" sideOffset={12}>
                    <div className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      {group.label}
                    </div>
                    <DropdownMenuSeparator />
                    {group.visibleItems.map((sub) => {
                      const isSubActive = isSubRouteActive(location.pathname, sub.to);
                      return (
                        <DropdownMenuItem
                          key={sub.to}
                          onSelect={() => handleNavigate(sub.to)}
                          className={cn(
                            isSubActive && "bg-[#ECF6F2] font-semibold text-[#1B4D3E]"
                          )}
                        >
                          {sub.label}
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              );
            }

            return (
              <div key={group.id} className="space-y-1">
                <button
                  id={includeControlIds ? group.id : undefined}
                  data-testid={includeControlIds ? group.id : undefined}
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() => toggleGroup(group.id)}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-[13.5px] font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60",
                    isGroupActive
                      ? "bg-white/14 text-white font-semibold"
                      : "text-emerald-50/88 hover:bg-white/10 hover:text-white"
                  )}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="h-[17px] w-[17px] shrink-0 opacity-95" aria-hidden="true" />
                    <span className="truncate">{group.label}</span>
                  </span>
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 shrink-0 opacity-75 transition-transform duration-150",
                      isExpanded ? "rotate-0" : "-rotate-90"
                    )}
                    aria-hidden="true"
                  />
                </button>

                {isExpanded ? (
                  <div className="ml-[19px] space-y-0.5 border-l border-white/18 pl-2.5 py-0.5">
                    {group.visibleItems.map((sub) => {
                      const isSubActive = isSubRouteActive(location.pathname, sub.to);
                      return (
                        <button
                          key={sub.to}
                          type="button"
                          onClick={() => handleNavigate(sub.to)}
                          className={cn(
                            "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] transition-all cursor-pointer",
                            isSubActive
                              ? "bg-white font-semibold text-[#1B4D3E] shadow-[0_1px_3px_rgba(0,0,0,0.12)]"
                              : "text-emerald-50/84 hover:bg-white/10 hover:text-white"
                          )}
                        >
                          <span className="leading-snug">{sub.label}</span>
                          {isSubActive ? (
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#2D7A62]"
                              aria-hidden="true"
                            />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
        </nav>

        {/* Sticky Sidebar Footer: Change Password + Calm Translucent Pill Logout */}
        <div className="shrink-0 space-y-2 border-t border-white/14 p-3">
          <button
            id={includeControlIds ? "butDoiMatKhau" : undefined}
            data-testid={includeControlIds ? "butDoiMatKhau" : undefined}
            type="button"
            onClick={() => handleNavigate("/change-password")}
            title={isRail ? UI_STRINGS.nav.changePassword : undefined}
            className={cn(
              "flex w-full items-center rounded-xl text-[13.5px] font-medium transition-colors cursor-pointer",
              isRail ? "justify-center p-2.5" : "justify-between gap-2.5 px-3 py-2",
              isChangePasswordActive
                ? "bg-white/16 text-white font-semibold ring-1 ring-white/15"
                : "text-emerald-50/88 hover:bg-white/10 hover:text-white"
            )}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
              {!isRail ? <span className="truncate">{UI_STRINGS.nav.changePassword}</span> : null}
            </span>
            {!isRail && isChangePasswordActive ? (
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.65)]"
                aria-hidden="true"
              />
            ) : null}
          </button>

          <button
            id={includeControlIds ? "butDangXuat" : undefined}
            data-testid={includeControlIds ? "butDangXuat" : undefined}
            type="button"
            onClick={() => setLogoutOpen(true)}
            title={isRail ? UI_STRINGS.nav.logout : undefined}
            className={cn(
              "flex w-full items-center justify-center rounded-full border border-white/22 bg-white/12 text-[13.5px] font-medium text-white transition-all hover:border-white/35 hover:bg-white/20 active:scale-[0.99] cursor-pointer",
              isRail ? "mx-auto h-10 w-10 p-0" : "gap-2 px-4 py-2"
            )}
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!isRail ? <span>{UI_STRINGS.nav.logout}</span> : null}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#F8FAFC] print:block print:bg-white">
      {/* Desktop Vertical Sidebar */}
      <aside
        className={cn(
          "hidden shrink-0 lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col transition-[width] duration-200 print:hidden",
          sidebarCollapsed ? "w-[74px]" : "w-[276px]"
        )}
      >
        {renderSidebarContent("desktop")}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileDrawerOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden print:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px]"
            aria-hidden="true"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-[272px] max-w-[85vw] flex-col shadow-xl">
            {renderSidebarContent("mobile")}
          </aside>
        </div>
      ) : null}

      {/* Main Content Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Minimal Flat 2.0 Top Utility Header */}
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-slate-200/85 bg-white/95 px-4 backdrop-blur-xs sm:px-6 lg:px-8 print:hidden">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label={UI_STRINGS.nav.openMobileMenuAria}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 lg:hidden cursor-pointer"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>

            {/* Clean 2- or 3-Level Breadcrumb Trail */}
            <div className="flex min-w-0 items-center gap-1.5 text-sm">
              {breadcrumbs.group ? (
                <>
                  <span className="hidden truncate font-medium text-slate-400 sm:inline">
                    {breadcrumbs.group}
                  </span>
                  <ChevronRight
                    className="hidden h-3.5 w-3.5 shrink-0 text-slate-300 sm:inline"
                    aria-hidden="true"
                  />
                </>
              ) : null}
              {breadcrumbs.parent ? (
                <>
                  <span className="hidden truncate font-medium text-slate-500 md:inline">
                    {breadcrumbs.parent}
                  </span>
                  <ChevronRight
                    className="hidden h-3.5 w-3.5 shrink-0 text-slate-300 md:inline"
                    aria-hidden="true"
                  />
                </>
              ) : null}
              <span className="truncate font-semibold text-slate-800">
                {breadcrumbs.page}
              </span>
            </div>
          </div>

          {/* Right User Identity Pill (`lblNguoiDung`) */}
          <div className="flex items-center gap-2 shrink-0">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  id="lblNguoiDung"
                  data-testid="lblNguoiDung"
                  type="button"
                  className="flex items-center gap-2.5 rounded-full border border-slate-200/90 bg-slate-50/70 py-1 pl-1.5 pr-3 text-left transition-colors hover:border-slate-300 hover:bg-slate-100/70 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D7A62]/35"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#2D7A62] text-xs font-bold tracking-tight text-white">
                    {userInitials}
                  </span>
                  <div className="hidden sm:block leading-tight">
                    <p className="max-w-[160px] truncate text-xs font-semibold text-slate-900">
                      {user?.full_name}
                    </p>
                    <p className="max-w-[160px] truncate text-[11px] font-medium text-slate-500">
                      {user?.group_name}
                    </p>
                  </div>
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <div className="px-3 py-2">
                  <p className="truncate text-sm font-semibold text-slate-900">
                    {user?.full_name}
                  </p>
                  <p className="truncate text-xs text-slate-500">{user?.group_name}</p>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={() => handleNavigate("/change-password")}
                  className="gap-2"
                >
                  <KeyRound className="h-4 w-4 text-slate-500" aria-hidden="true" />
                  <span>{UI_STRINGS.nav.changePassword}</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={() => setLogoutOpen(true)}
                  className="gap-2 text-red-600 hover:bg-red-50 hover:text-red-700 focus:bg-red-50 focus:text-red-700"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>{UI_STRINGS.nav.logout}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Generous Flat 2.0 Page Canvas */}
        <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-7 print:max-w-none print:p-0">
          <Outlet />
        </main>
      </div>

      {/* Logout Confirmation Modal (`dlgXacNhanDangXuat`, Table 5.4) */}
      <AlertDialog open={logoutOpen} onOpenChange={setLogoutOpen}>
        <AlertDialogContent id="dlgXacNhanDangXuat" data-testid="dlgXacNhanDangXuat">
          <AlertDialogHeader>
            <AlertDialogTitle>{UI_STRINGS.logoutDialog.title}</AlertDialogTitle>
            <AlertDialogDescription>
              {UI_STRINGS.logoutDialog.description}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button
              id="butHuyDangXuat"
              data-testid="butHuyDangXuat"
              type="button"
              variant="outline"
              disabled={isLoggingOut}
              onClick={() => setLogoutOpen(false)}
            >
              {UI_STRINGS.logoutDialog.cancelButton}
            </Button>
            <Button
              id="butXacNhanDangXuat"
              data-testid="butXacNhanDangXuat"
              type="button"
              variant="destructive"
              disabled={isLoggingOut}
              onClick={() => void handleConfirmLogout()}
            >
              {UI_STRINGS.logoutDialog.confirmButton}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
