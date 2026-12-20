import { Tags } from "lucide-react";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  CatalogDeleteScreen,
  type CatalogDeleteScreenConfig,
} from "@/features/settings/components/CatalogDeleteScreen";

const CONFIG: CatalogDeleteScreenConfig = {
  resource: "genres",
  screenCode: "MH25",
  parentRoute: "/settings/genres",
  icon: <Tags className="h-5 w-5" aria-hidden="true" />,
  title: UI_STRINGS.catalogs.genres.deleteTitle,
  subtitle: UI_STRINGS.catalogs.genres.deleteSubtitle,
  idLabel: UI_STRINGS.catalogs.genres.idColumn,
  nameLabel: UI_STRINGS.catalogs.genres.nameColumn,
  refCountLabel: UI_STRINGS.catalogs.genres.refCountLabel,
  idControlId: "lblMaTheLoai",
  nameControlId: "lblTenTheLoai",
  refCountControlId: "lblSoDauSachThamChieu",
  notFoundMessage: UI_STRINGS.catalogs.genres.notFound,
  goneMessage: UI_STRINGS.catalogs.genres.gone,
  blockedMessage: UI_STRINGS.catalogs.genres.deleteBlocked,
  warningMessage: UI_STRINGS.catalogs.genres.deleteWarning,
  deleteSuccessMessage: UI_STRINGS.catalogs.genres.deleteSuccess,
};

/**
 * MH25 — Delete Genre ("Màn hình Xóa thể loại", Tables 5.50–5.51).
 */
export function DeleteGenrePage() {
  return <CatalogDeleteScreen config={CONFIG} />;
}
