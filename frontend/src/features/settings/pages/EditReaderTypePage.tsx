import { Users } from "lucide-react";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  CatalogEditScreen,
  type CatalogEditScreenConfig,
} from "@/features/settings/components/CatalogEditScreen";

const CONFIG: CatalogEditScreenConfig = {
  resource: "reader-types",
  screenCode: "MH21",
  parentRoute: "/settings/reader-types",
  icon: <Users className="h-5 w-5" aria-hidden="true" />,
  maxLength: 50,
  title: UI_STRINGS.catalogs.readerTypes.editTitle,
  subtitle: UI_STRINGS.catalogs.readerTypes.editSubtitle,
  idLabel: UI_STRINGS.catalogs.readerTypes.idColumn,
  nameLabel: UI_STRINGS.catalogs.readerTypes.editNameLabel,
  namePlaceholder: UI_STRINGS.catalogs.readerTypes.newNamePlaceholder,
  idControlId: "lblMaLoaiDocGia",
  inputControlId: "txtTenLoaiDocGia",
  notFoundMessage: UI_STRINGS.catalogs.readerTypes.notFound,
  goneMessage: UI_STRINGS.catalogs.readerTypes.gone,
  nameInvalidMessage: UI_STRINGS.catalogs.readerTypes.nameInvalid,
  updateSuccessMessage: UI_STRINGS.catalogs.readerTypes.updateSuccess,
};

/**
 * MH21 — Edit Reader Type ("Màn hình Sửa loại độc giả", Tables 5.42–5.43).
 */
export function EditReaderTypePage() {
  return <CatalogEditScreen config={CONFIG} />;
}
