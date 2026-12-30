import type {
  LossBookCondition,
  ReturnCondition,
  ReturnContextResponse,
  ReturnSlipResponse,
} from "@/features/circulation/api/circulation-api";

const RETURN_DRAFT_STORAGE_KEY = "library_mh14_mh15_return_draft";

export interface ReturnRowSelection {
  checked: boolean;
  condition: ReturnCondition;
  damageRate?: number | null;
}

export interface StoredReturnFlowState {
  searchInput: string;
  context: ReturnContextResponse;
  returnDateText: string;
  rowSelections: Record<number, ReturnRowSelection>;
  savedSlip: ReturnSlipResponse | null;
  activeLossCopyId: number | null;
  pendingRestore: boolean;
}

export function saveReturnFlowState(state: StoredReturnFlowState): void {
  try {
    window.sessionStorage.setItem(RETURN_DRAFT_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function readReturnFlowState(): StoredReturnFlowState | null {
  try {
    const raw = window.sessionStorage.getItem(RETURN_DRAFT_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<StoredReturnFlowState>;
    if (
      typeof parsed.searchInput === "string" &&
      parsed.context &&
      typeof parsed.returnDateText === "string" &&
      parsed.rowSelections &&
      typeof parsed.rowSelections === "object"
    ) {
      return {
        searchInput: parsed.searchInput,
        context: parsed.context,
        returnDateText: parsed.returnDateText,
        rowSelections: parsed.rowSelections,
        savedSlip: parsed.savedSlip ?? null,
        activeLossCopyId:
          typeof parsed.activeLossCopyId === "number" ? parsed.activeLossCopyId : null,
        pendingRestore: Boolean(parsed.pendingRestore),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function updateDraftLossCondition(
  copyId: number,
  condition: LossBookCondition,
  damageRate?: number | null
): boolean {
  const existing = readReturnFlowState();
  if (!existing || existing.savedSlip !== null) {
    return false;
  }
  const currentRow = existing.rowSelections[copyId];
  if (!currentRow || !currentRow.checked) {
    return false;
  }
  saveReturnFlowState({
    ...existing,
    rowSelections: {
      ...existing.rowSelections,
      [copyId]: {
        checked: true,
        condition,
        damageRate: condition === "Hư hỏng" ? (damageRate ?? currentRow.damageRate ?? null) : null,
      },
    },
    activeLossCopyId: null,
    pendingRestore: true,
  });
  return true;
}

export function clearReturnFlowState(): void {
  try {
    window.sessionStorage.removeItem(RETURN_DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}
