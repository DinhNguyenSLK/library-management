import { Users } from "lucide-react";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  CatalogDeleteScreen,
  type CatalogDeleteScreenConfig,
} from "@/features/settings/components/CatalogDeleteScreen";

const CONFIG: CatalogDeleteScreenConfig = {
  resource: "reader-types",
  screenCode: "MH22",
  parentRoute: "/settings/reader-types",
  icon: <Users className="h-5 w-5" aria-hidden="true" />,
  title: UI_STRINGS.catalogs.readerTypes.deleteTitle,
  subtitle: UI_STRINGS.catalogs.readerTypes.deleteSubtitle,
  idLabel: UI_STRINGS.catalogs.readerTypes.idColumn,
  nameLabel: UI_STRINGS.catalogs.readerTypes.nameColumn,
  refCountLabel: UI_STRINGS.catalogs.readerTypes.refCountLabel,
  idControlId: "lblMaLoaiDocGia",
  nameControlId: "lblTenLoaiDocGia",
  refCountControlId: "lblSoDocGiaThamChieu",
  notFoundMessage: UI_STRINGS.catalogs.readerTypes.notFound,
  goneMessage: UI_STRINGS.catalogs.readerTypes.gone,
  blockedMessage: UI_STRINGS.catalogs.readerTypes.deleteBlocked,
  warningMessage: UI_STRINGS.catalogs.readerTypes.deleteWarning,
  deleteSuccessMessage: UI_STRINGS.catalogs.readerTypes.deleteSuccess,
};

/**
 * MH22 — Delete Reader Type ("Màn hình Xóa loại độc giả", Tables 5.44–5.45).
 */
export function DeleteReaderTypePage() {
  return <CatalogDeleteScreen config={CONFIG} />;
}
