import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { FUNCTION_IDS } from "@/constants/permissions";
import { UI_STRINGS } from "@/constants/ui-strings";
import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PlaceholderScreenPage } from "@/app/PlaceholderScreenPage";
import { LoginPage } from "@/features/auth/pages/LoginPage";
import { ChangePasswordPage } from "@/features/auth/pages/ChangePasswordPage";
import { DashboardPage } from "@/features/dashboard/pages/DashboardPage";

/**
 * Complete 36-screen route registry (`MH01`–`MH36`) matching Table 5.1 1-to-1.
 */
export function AppRouter() {
  return (
    <Routes>
      {/* MH01 — Login (public, no AppShell nav bar) */}
      <Route path="/login" element={<LoginPage />} />

      {/* Authenticated shell shared across MH02–MH36 */}
      <Route
        element={
          <ProtectedRoute>
            <AppShell />
          </ProtectedRoute>
        }
      >
        {/* MH02 — Main Dashboard */}
        <Route path="/" element={<DashboardPage />} />

        {/* MH03 — Change Password */}
        <Route path="/change-password" element={<ChangePasswordPage />} />

        {/* MH04–MH08 — Reader Management */}
        <Route
          path="/readers"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.MANAGE_READERS]}>
              <PlaceholderScreenPage screenCode="MH04" title={UI_STRINGS.screens.MH04} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/readers/new"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.CREATE_READER]}>
              <PlaceholderScreenPage screenCode="MH05" title={UI_STRINGS.screens.MH05} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/readers/:id/edit"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.MANAGE_READERS]}>
              <PlaceholderScreenPage screenCode="MH06" title={UI_STRINGS.screens.MH06} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/readers/:id/delete"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.MANAGE_READERS]}>
              <PlaceholderScreenPage screenCode="MH07" title={UI_STRINGS.screens.MH07} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/readers/renew"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.RENEW_READER]}>
              <PlaceholderScreenPage screenCode="MH08" title={UI_STRINGS.screens.MH08} />
            </ProtectedRoute>
          }
        />

        {/* MH09–MH12 — Book Management & Stock Retirement */}
        <Route
          path="/books"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.SEARCH_BOOKS]}>
              <PlaceholderScreenPage screenCode="MH09" title={UI_STRINGS.screens.MH09} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/books/:copyId/retire"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.HANDLE_LOST_DAMAGED]}>
              <PlaceholderScreenPage screenCode="MH10" title={UI_STRINGS.screens.MH10} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/books/titles/new"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.RECEIVE_BOOKS]}>
              <PlaceholderScreenPage screenCode="MH11" title={UI_STRINGS.screens.MH11} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/books/receipts/new"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.RECEIVE_BOOKS]}>
              <PlaceholderScreenPage screenCode="MH12" title={UI_STRINGS.screens.MH12} />
            </ProtectedRoute>
          }
        />

        {/* MH13–MH16 — Circulation, Loss Handling & Fines */}
        <Route
          path="/circulation/borrows/new"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.BORROW_BOOKS]}>
              <PlaceholderScreenPage screenCode="MH13" title={UI_STRINGS.screens.MH13} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/circulation/returns/new"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.RETURN_BOOKS]}>
              <PlaceholderScreenPage screenCode="MH14" title={UI_STRINGS.screens.MH14} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/circulation/returns/loss-form"
          element={
            <ProtectedRoute
              requiredPermissions={[
                FUNCTION_IDS.RETURN_BOOKS,
                FUNCTION_IDS.HANDLE_LOST_DAMAGED,
              ]}
            >
              <PlaceholderScreenPage screenCode="MH15" title={UI_STRINGS.screens.MH15} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/circulation/loss-records/:recordId"
          element={
            <ProtectedRoute
              requiredPermissions={[
                FUNCTION_IDS.RETURN_BOOKS,
                FUNCTION_IDS.HANDLE_LOST_DAMAGED,
              ]}
            >
              <PlaceholderScreenPage screenCode="MH15" title={UI_STRINGS.screens.MH15} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/circulation/fines/new"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.COLLECT_FINES]}>
              <PlaceholderScreenPage screenCode="MH16" title={UI_STRINGS.screens.MH16} />
            </ProtectedRoute>
          }
        />

        {/* MH17–MH18 — Statistical Reports */}
        <Route
          path="/reports/borrows-by-genre"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.GENERATE_REPORTS]}>
              <PlaceholderScreenPage screenCode="MH17" title={UI_STRINGS.screens.MH17} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/reports/overdue-books"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.GENERATE_REPORTS]}>
              <PlaceholderScreenPage screenCode="MH18" title={UI_STRINGS.screens.MH18} />
            </ProtectedRoute>
          }
        />

        {/* MH19–MH28 — Regulations & Master Catalogs */}
        <Route
          path="/settings/parameters"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.CHANGE_REGULATIONS]}>
              <PlaceholderScreenPage screenCode="MH19" title={UI_STRINGS.screens.MH19} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/reader-types"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.CHANGE_REGULATIONS]}>
              <PlaceholderScreenPage screenCode="MH20" title={UI_STRINGS.screens.MH20} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/reader-types/:id/edit"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.CHANGE_REGULATIONS]}>
              <PlaceholderScreenPage screenCode="MH21" title={UI_STRINGS.screens.MH21} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/reader-types/:id/delete"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.CHANGE_REGULATIONS]}>
              <PlaceholderScreenPage screenCode="MH22" title={UI_STRINGS.screens.MH22} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/genres"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.CHANGE_REGULATIONS]}>
              <PlaceholderScreenPage screenCode="MH23" title={UI_STRINGS.screens.MH23} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/genres/:id/edit"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.CHANGE_REGULATIONS]}>
              <PlaceholderScreenPage screenCode="MH24" title={UI_STRINGS.screens.MH24} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/genres/:id/delete"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.CHANGE_REGULATIONS]}>
              <PlaceholderScreenPage screenCode="MH25" title={UI_STRINGS.screens.MH25} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/authors"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.CHANGE_REGULATIONS]}>
              <PlaceholderScreenPage screenCode="MH26" title={UI_STRINGS.screens.MH26} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/authors/:id/edit"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.CHANGE_REGULATIONS]}>
              <PlaceholderScreenPage screenCode="MH27" title={UI_STRINGS.screens.MH27} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/authors/:id/delete"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.CHANGE_REGULATIONS]}>
              <PlaceholderScreenPage screenCode="MH28" title={UI_STRINGS.screens.MH28} />
            </ProtectedRoute>
          }
        />

        {/* MH29–MH36 — Accounts & RBAC */}
        <Route
          path="/admin/accounts"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC]}>
              <PlaceholderScreenPage screenCode="MH29" title={UI_STRINGS.screens.MH29} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/accounts/new"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC]}>
              <PlaceholderScreenPage screenCode="MH30" title={UI_STRINGS.screens.MH30} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/accounts/:username/edit"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC]}>
              <PlaceholderScreenPage screenCode="MH31" title={UI_STRINGS.screens.MH31} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/accounts/:username/delete"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC]}>
              <PlaceholderScreenPage screenCode="MH32" title={UI_STRINGS.screens.MH32} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/groups"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC]}>
              <PlaceholderScreenPage screenCode="MH33" title={UI_STRINGS.screens.MH33} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/groups/new"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC]}>
              <PlaceholderScreenPage screenCode="MH34" title={UI_STRINGS.screens.MH34} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/groups/:id/permissions"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC]}>
              <PlaceholderScreenPage screenCode="MH35" title={UI_STRINGS.screens.MH35} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/groups/:id/delete"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC]}>
              <PlaceholderScreenPage screenCode="MH36" title={UI_STRINGS.screens.MH36} />
            </ProtectedRoute>
          }
        />
      </Route>

      {/* Fallback unknown paths to MH02 (which redirects to MH01 if unauthenticated) */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
