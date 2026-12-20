import { Feather } from "lucide-react";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  CatalogEditScreen,
  type CatalogEditScreenConfig,
} from "@/features/settings/components/CatalogEditScreen";

const CONFIG: CatalogEditScreenConfig = {
  resource: "authors",
  screenCode: "MH27",
  parentRoute: "/settings/authors",
  icon: <Feather className="h-5 w-5" aria-hidden="true" />,
  maxLength: 100,
  title: UI_STRINGS.catalogs.authors.editTitle,
  subtitle: UI_STRINGS.catalogs.authors.editSubtitle,
  idLabel: UI_STRINGS.catalogs.authors.idColumn,
  nameLabel: UI_STRINGS.catalogs.authors.editNameLabel,
  namePlaceholder: UI_STRINGS.catalogs.authors.newNamePlaceholder,
  idControlId: "lblMaTacGia",
  inputControlId: "txtTenTacGia",
  notFoundMessage: UI_STRINGS.catalogs.authors.notFound,
  goneMessage: UI_STRINGS.catalogs.authors.gone,
  nameInvalidMessage: UI_STRINGS.catalogs.authors.nameInvalid,
  updateSuccessMessage: UI_STRINGS.catalogs.authors.updateSuccess,
};

/**
 * MH27 — Edit Author ("Màn hình Sửa tác giả", Tables 5.54–5.55).
 */
export function EditAuthorPage() {
  return <CatalogEditScreen config={CONFIG} />;
}
