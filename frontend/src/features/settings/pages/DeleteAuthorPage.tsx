import { Feather } from "lucide-react";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  CatalogDeleteScreen,
  type CatalogDeleteScreenConfig,
} from "@/features/settings/components/CatalogDeleteScreen";

const CONFIG: CatalogDeleteScreenConfig = {
  resource: "authors",
  screenCode: "MH28",
  parentRoute: "/settings/authors",
  icon: <Feather className="h-5 w-5" aria-hidden="true" />,
  title: UI_STRINGS.catalogs.authors.deleteTitle,
  subtitle: UI_STRINGS.catalogs.authors.deleteSubtitle,
  idLabel: UI_STRINGS.catalogs.authors.idColumn,
  nameLabel: UI_STRINGS.catalogs.authors.nameColumn,
  refCountLabel: UI_STRINGS.catalogs.authors.refCountLabel,
  idControlId: "lblMaTacGia",
  nameControlId: "lblTenTacGia",
  refCountControlId: "lblSoDauSachThamChieu",
  notFoundMessage: UI_STRINGS.catalogs.authors.notFound,
  goneMessage: UI_STRINGS.catalogs.authors.gone,
  blockedMessage: UI_STRINGS.catalogs.authors.deleteBlocked,
  warningMessage: UI_STRINGS.catalogs.authors.deleteWarning,
  deleteSuccessMessage: UI_STRINGS.catalogs.authors.deleteSuccess,
};

/**
 * MH28 — Delete Author ("Màn hình Xóa tác giả", Tables 5.56–5.57).
 */
export function DeleteAuthorPage() {
  return <CatalogDeleteScreen config={CONFIG} />;
}
