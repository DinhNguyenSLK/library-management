import { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  BookOpen,
  ChevronDown,
  Home,
  KeyRound,
  LogOut,
  UserCircle2,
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
  activePrefixes: readonly string[];
  permissions: readonly number[];
  items: readonly NavSubItem[];
}

const NAV_GROUPS: readonly NavGroupConfig[] = [
  {
    id: "mnuQuanLyDocGia",
    label: UI_STRINGS.nav.readersGroup,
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

/**
 * Persistent permission-driven fixed navigation shell shared across MH02–MH36 (Table 5.4).
 * Automatically hidden during `@media print` (`print:hidden`).
 */
export function AppShell() {
  const { user, logout, hasPermission, hasAnyPermission } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [logoutOpen, setLogoutOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  useEffect(() => {
    if (
      !location.pathname.startsWith("/circulation/returns") &&
      !location.pathname.startsWith("/circulation/loss-records/")
    ) {
      clearReturnFlowState();
    }
  }, [location.pathname]);

  const isHomeActive = location.pathname === "/";

  function handleHomeClick() {
    void queryClient.invalidateQueries({ queryKey: ["dashboard", "summary"] });
    navigate("/", { state: { clearBanner: true } });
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

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-40 border-b border-[#162D4B] bg-[#1E3A5F] text-white shadow-xs print:hidden">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 lg:px-6">
          {/* Brand & Home */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleHomeClick}
              className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-white/10 cursor-pointer"
            >
              <BookOpen className="h-5 w-5 text-blue-200" aria-hidden="true" />
              <span className="text-sm font-bold tracking-tight whitespace-nowrap">
                {UI_STRINGS.app.shortTitle}
              </span>
            </button>
          </div>

          {/* Primary Permission-Driven Navigation */}
          <nav
            aria-label={UI_STRINGS.nav.primaryNavAria}
            className="flex flex-1 items-center gap-1 overflow-x-auto py-1"
          >
            <button
              id="mnuTrangChu"
              data-testid="mnuTrangChu"
              type="button"
              onClick={handleHomeClick}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors cursor-pointer",
                isHomeActive
                  ? "bg-white/15 text-white"
                  : "text-blue-100 hover:bg-white/10 hover:text-white"
              )}
            >
              <Home className="h-4 w-4" aria-hidden="true" />
              <span>{UI_STRINGS.nav.home}</span>
            </button>

            {NAV_GROUPS.map((group) => {
              if (!hasAnyPermission(group.permissions)) {
                return null;
              }
              const visibleItems = group.items.filter((item) =>
                hasPermission(item.permission)
              );
              if (visibleItems.length === 0) {
                return null;
              }

              const isGroupActive = group.activePrefixes.some((prefix) =>
                location.pathname.startsWith(prefix)
              );

              return (
                <DropdownMenu key={group.id}>
                  <DropdownMenuTrigger asChild>
                    <button
                      id={group.id}
                      data-testid={group.id}
                      type="button"
                      className={cn(
                        "inline-flex items-center gap-1 rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60",
                        isGroupActive
                          ? "bg-white/15 text-white"
                          : "text-blue-100 hover:bg-white/10 hover:text-white"
                      )}
                    >
                      <span>{group.label}</span>
                      <ChevronDown className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    {visibleItems.map((sub) => {
                      const isSubActive = location.pathname === sub.to;
                      return (
                        <DropdownMenuItem
                          key={sub.to}
                          onSelect={() => navigate(sub.to)}
                          className={cn(
                            isSubActive && "bg-blue-50 font-semibold text-[#1E3A5F]"
                          )}
                        >
                          {sub.label}
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              );
            })}
          </nav>

          {/* User Profile & Account Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  id="lblNguoiDung"
                  data-testid="lblNguoiDung"
                  type="button"
                  className="flex items-center gap-2 rounded-md border border-white/20 bg-white/10 px-3 py-1.5 text-left transition-colors hover:bg-white/15 cursor-pointer"
                >
                  <UserCircle2 className="h-5 w-5 text-blue-200 shrink-0" aria-hidden="true" />
                  <div className="hidden sm:block leading-tight">
                    <p className="max-w-[150px] truncate text-xs font-semibold text-white">
                      {user?.full_name}
                    </p>
                    <p className="max-w-[150px] truncate text-[11px] text-blue-200">
                      {user?.group_name}
                    </p>
                  </div>
                  <ChevronDown className="h-3.5 w-3.5 text-blue-200" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <div className="px-3 py-2 sm:hidden">
                  <p className="text-sm font-semibold text-slate-900">{user?.full_name}</p>
                  <p className="text-xs text-slate-500">{user?.group_name}</p>
                </div>
                <DropdownMenuSeparator className="sm:hidden" />
                <DropdownMenuItem
                  id="butDoiMatKhau"
                  data-testid="butDoiMatKhau"
                  onSelect={() => navigate("/change-password")}
                  className="gap-2"
                >
                  <KeyRound className="h-4 w-4 text-slate-500" aria-hidden="true" />
                  <span>{UI_STRINGS.nav.changePassword}</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  id="butDangXuat"
                  data-testid="butDangXuat"
                  onSelect={() => setLogoutOpen(true)}
                  className="gap-2 text-red-600 hover:bg-red-50 hover:text-red-700 focus:bg-red-50 focus:text-red-700"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  <span>{UI_STRINGS.nav.logout}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 lg:px-6 print:max-w-none print:p-0">
        <Outlet />
      </main>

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
