import { Users } from "lucide-react";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  CatalogListScreen,
  type CatalogListScreenConfig,
} from "@/features/settings/components/CatalogListScreen";

const CONFIG: CatalogListScreenConfig = {
  resource: "reader-types",
  screenCode: "MH20",
  baseRoute: "/settings/reader-types",
  icon: <Users className="h-5 w-5" aria-hidden="true" />,
  maxLength: 50,
  title: UI_STRINGS.catalogs.readerTypes.listTitle,
  subtitle: UI_STRINGS.catalogs.readerTypes.listSubtitle,
  addSectionTitle: UI_STRINGS.catalogs.readerTypes.addSectionTitle,
  newNameLabel: UI_STRINGS.catalogs.readerTypes.newNameLabel,
  newNamePlaceholder: UI_STRINGS.catalogs.readerTypes.newNamePlaceholder,
  addButtonLabel: UI_STRINGS.catalogs.readerTypes.addButton,
  addingButtonLabel: UI_STRINGS.catalogs.readerTypes.addingButton,
  idColumnHeader: UI_STRINGS.catalogs.readerTypes.idColumn,
  nameColumnHeader: UI_STRINGS.catalogs.readerTypes.nameColumn,
  addSuccessMessage: UI_STRINGS.catalogs.readerTypes.addSuccess,
  nameInvalidMessage: UI_STRINGS.catalogs.readerTypes.nameInvalid,
  emptyListMessage: UI_STRINGS.catalogs.readerTypes.emptyList,
  inputControlId: "txtTenLoaiDocGiaMoi",
  addButtonControlId: "butThemLoaiDocGia",
  tableControlId: "tblLoaiDocGia",
};

/**
 * MH20 — Reader Types Management ("Màn hình Quản lý loại độc giả", Tables 5.40–5.41).
 */
export function ReaderTypesPage() {
  return <CatalogListScreen config={CONFIG} />;
}
