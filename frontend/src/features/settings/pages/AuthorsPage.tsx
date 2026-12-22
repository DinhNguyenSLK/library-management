import { Feather } from "lucide-react";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  CatalogListScreen,
  type CatalogListScreenConfig,
} from "@/features/settings/components/CatalogListScreen";

const CONFIG: CatalogListScreenConfig = {
  resource: "authors",
  screenCode: "MH26",
  baseRoute: "/settings/authors",
  icon: <Feather className="h-5 w-5" aria-hidden="true" />,
  maxLength: 100,
  title: UI_STRINGS.catalogs.authors.listTitle,
  subtitle: UI_STRINGS.catalogs.authors.listSubtitle,
  addSectionTitle: UI_STRINGS.catalogs.authors.addSectionTitle,
  newNameLabel: UI_STRINGS.catalogs.authors.newNameLabel,
  newNamePlaceholder: UI_STRINGS.catalogs.authors.newNamePlaceholder,
  addButtonLabel: UI_STRINGS.catalogs.authors.addButton,
  addingButtonLabel: UI_STRINGS.catalogs.authors.addingButton,
  idColumnHeader: UI_STRINGS.catalogs.authors.idColumn,
  nameColumnHeader: UI_STRINGS.catalogs.authors.nameColumn,
  addSuccessMessage: UI_STRINGS.catalogs.authors.addSuccess,
  nameInvalidMessage: UI_STRINGS.catalogs.authors.nameInvalid,
  emptyListMessage: UI_STRINGS.catalogs.authors.emptyList,
  inputControlId: "txtTenTacGiaMoi",
  addButtonControlId: "butThemTacGia",
  tableControlId: "tblTacGia",
  searchable: {
    searchControlId: "txtTimTacGia",
    searchLabel: UI_STRINGS.catalogs.authors.searchLabel,
    searchPlaceholder: UI_STRINGS.catalogs.authors.searchPlaceholder,
    noMatchMessage: UI_STRINGS.catalogs.authors.noMatch,
    pageSize: 20,
    totalSummary: UI_STRINGS.catalogs.authors.totalSummary,
  },
};

/**
 * MH26 — Authors Management ("Màn hình Quản lý tác giả", Tables 5.52–5.53).
 */
export function AuthorsPage() {
  return <CatalogListScreen config={CONFIG} />;
}
