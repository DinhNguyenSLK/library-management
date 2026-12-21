import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { FUNCTION_IDS } from "@/constants/permissions";
import { UI_STRINGS } from "@/constants/ui-strings";
import { ProtectedRoute } from "@/app/ProtectedRoute";
import { PlaceholderScreenPage } from "@/app/PlaceholderScreenPage";
import { LoginPage } from "@/features/auth/pages/LoginPage";
import { ChangePasswordPage } from "@/features/auth/pages/ChangePasswordPage";
import { DashboardPage } from "@/features/dashboard/pages/DashboardPage";
import { ReadersPage } from "@/features/readers/pages/ReadersPage";
import { CreateReaderPage } from "@/features/readers/pages/CreateReaderPage";
import { EditReaderPage } from "@/features/readers/pages/EditReaderPage";
import { DeleteReaderPage } from "@/features/readers/pages/DeleteReaderPage";
import { RenewReaderCardPage } from "@/features/readers/pages/RenewReaderCardPage";
import { BooksPage } from "@/features/books/pages/BooksPage";
import { RetireBookCopyPage } from "@/features/books/pages/RetireBookCopyPage";
import { AddBookTitlePage } from "@/features/books/pages/AddBookTitlePage";
import { CreateBookReceiptPage } from "@/features/books/pages/CreateBookReceiptPage";
import { CreateBorrowSlipPage } from "@/features/circulation/pages/CreateBorrowSlipPage";
import { CreateReturnSlipPage } from "@/features/circulation/pages/CreateReturnSlipPage";
import { LossDamageFormPage } from "@/features/circulation/pages/LossDamageFormPage";
import { CreateFineReceiptPage } from "@/features/circulation/pages/CreateFineReceiptPage";
import { ParametersPage } from "@/features/settings/pages/ParametersPage";
import { ReaderTypesPage } from "@/features/settings/pages/ReaderTypesPage";
import { EditReaderTypePage } from "@/features/settings/pages/EditReaderTypePage";
import { DeleteReaderTypePage } from "@/features/settings/pages/DeleteReaderTypePage";
import { GenresPage } from "@/features/settings/pages/GenresPage";
import { EditGenrePage } from "@/features/settings/pages/EditGenrePage";
import { DeleteGenrePage } from "@/features/settings/pages/DeleteGenrePage";
import { AuthorsPage } from "@/features/settings/pages/AuthorsPage";
import { EditAuthorPage } from "@/features/settings/pages/EditAuthorPage";
import { DeleteAuthorPage } from "@/features/settings/pages/DeleteAuthorPage";
import { AccountsPage } from "@/features/admin/pages/AccountsPage";
import { CreateAccountPage } from "@/features/admin/pages/CreateAccountPage";
import { EditAccountPage } from "@/features/admin/pages/EditAccountPage";
import { DeleteAccountPage } from "@/features/admin/pages/DeleteAccountPage";
import { GroupsPage } from "@/features/admin/pages/GroupsPage";
import { CreateGroupPage } from "@/features/admin/pages/CreateGroupPage";
import { GroupPermissionsPage } from "@/features/admin/pages/GroupPermissionsPage";
import { DeleteGroupPage } from "@/features/admin/pages/DeleteGroupPage";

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
              <ReadersPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/readers/new"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.CREATE_READER]}>
              <CreateReaderPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/readers/:id/edit"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.MANAGE_READERS]}>
              <EditReaderPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/readers/:id/delete"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.MANAGE_READERS]}>
              <DeleteReaderPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/readers/renew"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.RENEW_READER]}>
              <RenewReaderCardPage />
            </ProtectedRoute>
          }
        />

        {/* MH09–MH12 — Book Management & Stock Retirement */}
        <Route
          path="/books"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.SEARCH_BOOKS]}>
              <BooksPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/books/:copyId/retire"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.HANDLE_LOST_DAMAGED]}>
              <RetireBookCopyPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/books/titles/new"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.RECEIVE_BOOKS]}>
              <AddBookTitlePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/books/receipts/new"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.RECEIVE_BOOKS]}>
              <CreateBookReceiptPage />
            </ProtectedRoute>
          }
        />

        {/* MH13–MH16 — Circulation, Loss Handling & Fines */}
        <Route
          path="/circulation/borrows/new"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.BORROW_BOOKS]}>
              <CreateBorrowSlipPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/circulation/returns/new"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.RETURN_BOOKS]}>
              <CreateReturnSlipPage />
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
              <LossDamageFormPage />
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
              <LossDamageFormPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/circulation/fines/new"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.COLLECT_FINES]}>
              <CreateFineReceiptPage />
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
              <ParametersPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/reader-types"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.CHANGE_REGULATIONS]}>
              <ReaderTypesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/reader-types/:id/edit"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.CHANGE_REGULATIONS]}>
              <EditReaderTypePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/reader-types/:id/delete"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.CHANGE_REGULATIONS]}>
              <DeleteReaderTypePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/genres"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.CHANGE_REGULATIONS]}>
              <GenresPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/genres/:id/edit"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.CHANGE_REGULATIONS]}>
              <EditGenrePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/genres/:id/delete"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.CHANGE_REGULATIONS]}>
              <DeleteGenrePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/authors"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.CHANGE_REGULATIONS]}>
              <AuthorsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/authors/:id/edit"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.CHANGE_REGULATIONS]}>
              <EditAuthorPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings/authors/:id/delete"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.CHANGE_REGULATIONS]}>
              <DeleteAuthorPage />
            </ProtectedRoute>
          }
        />

        {/* MH29–MH36 — Accounts & RBAC */}
        <Route
          path="/admin/accounts"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC]}>
              <AccountsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/accounts/new"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC]}>
              <CreateAccountPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/accounts/:username/edit"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC]}>
              <EditAccountPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/accounts/:username/delete"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC]}>
              <DeleteAccountPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/groups"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC]}>
              <GroupsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/groups/new"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC]}>
              <CreateGroupPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/groups/:id/permissions"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC]}>
              <GroupPermissionsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin/groups/:id/delete"
          element={
            <ProtectedRoute requiredPermissions={[FUNCTION_IDS.MANAGE_ACCOUNTS_RBAC]}>
              <DeleteGroupPage />
            </ProtectedRoute>
          }
        />
      </Route>

      {/* Fallback unknown paths to MH02 (which redirects to MH01 if unauthenticated) */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
