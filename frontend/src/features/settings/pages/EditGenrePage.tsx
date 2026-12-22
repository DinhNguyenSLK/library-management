import { Tags } from "lucide-react";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  CatalogEditScreen,
  type CatalogEditScreenConfig,
} from "@/features/settings/components/CatalogEditScreen";

const CONFIG: CatalogEditScreenConfig = {
  resource: "genres",
  screenCode: "MH24",
  parentRoute: "/settings/genres",
  icon: <Tags className="h-5 w-5" aria-hidden="true" />,
  maxLength: 50,
  title: UI_STRINGS.catalogs.genres.editTitle,
  subtitle: UI_STRINGS.catalogs.genres.editSubtitle,
  idLabel: UI_STRINGS.catalogs.genres.idColumn,
  nameLabel: UI_STRINGS.catalogs.genres.editNameLabel,
  namePlaceholder: UI_STRINGS.catalogs.genres.newNamePlaceholder,
  idControlId: "lblMaTheLoai",
  inputControlId: "txtTenTheLoai",
  notFoundMessage: UI_STRINGS.catalogs.genres.notFound,
  goneMessage: UI_STRINGS.catalogs.genres.gone,
  nameInvalidMessage: UI_STRINGS.catalogs.genres.nameInvalid,
  updateSuccessMessage: UI_STRINGS.catalogs.genres.updateSuccess,
};

/**
 * MH24 — Edit Genre ("Màn hình Sửa thể loại", Tables 5.48–5.49).
 */
export function EditGenrePage() {
  return <CatalogEditScreen config={CONFIG} />;
}
