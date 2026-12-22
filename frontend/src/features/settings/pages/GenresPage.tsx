import { Tags } from "lucide-react";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  CatalogListScreen,
  type CatalogListScreenConfig,
} from "@/features/settings/components/CatalogListScreen";

const CONFIG: CatalogListScreenConfig = {
  resource: "genres",
  screenCode: "MH23",
  baseRoute: "/settings/genres",
  icon: <Tags className="h-5 w-5" aria-hidden="true" />,
  maxLength: 50,
  title: UI_STRINGS.catalogs.genres.listTitle,
  subtitle: UI_STRINGS.catalogs.genres.listSubtitle,
  addSectionTitle: UI_STRINGS.catalogs.genres.addSectionTitle,
  newNameLabel: UI_STRINGS.catalogs.genres.newNameLabel,
  newNamePlaceholder: UI_STRINGS.catalogs.genres.newNamePlaceholder,
  addButtonLabel: UI_STRINGS.catalogs.genres.addButton,
  addingButtonLabel: UI_STRINGS.catalogs.genres.addingButton,
  idColumnHeader: UI_STRINGS.catalogs.genres.idColumn,
  nameColumnHeader: UI_STRINGS.catalogs.genres.nameColumn,
  addSuccessMessage: UI_STRINGS.catalogs.genres.addSuccess,
  nameInvalidMessage: UI_STRINGS.catalogs.genres.nameInvalid,
  emptyListMessage: UI_STRINGS.catalogs.genres.emptyList,
  inputControlId: "txtTenTheLoaiMoi",
  addButtonControlId: "butThemTheLoai",
  tableControlId: "tblTheLoai",
};

/**
 * MH23 — Genres Management ("Màn hình Quản lý thể loại", Tables 5.46–5.47).
 */
export function GenresPage() {
  return <CatalogListScreen config={CONFIG} />;
}
