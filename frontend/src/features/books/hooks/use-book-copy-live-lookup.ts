import { useCallback, useEffect, useRef } from "react";
import {
  lookupBookCopiesApi,
  type BookCopyLookupItem,
} from "@/features/books/api/books-api";
import { normalizeTrimmedText } from "@/lib/validation";

const DEFAULT_COPY_LOOKUP_DEBOUNCE_MS = 250;

export interface UseBookCopyLiveLookupOptions {
  query: string;
  enabled: boolean;
  onResults: (items: BookCopyLookupItem[]) => void;
  debounceMs?: number;
}

/**
 * Debounced realtime autocomplete hook for `txtMaCuonSach` on MH13.
 *
 * Previews matching book copies (all statuses with badges) from
 * `GET /api/v1/books/copies/lookup` while keeping explicit `"Thêm sách"` / Enter flow intact.
 */
export function useBookCopyLiveLookup({
  query,
  enabled,
  onResults,
  debounceMs = DEFAULT_COPY_LOOKUP_DEBOUNCE_MS,
}: UseBookCopyLiveLookupOptions) {
  const timerRef = useRef<number | null>(null);
  const requestIdRef = useRef(0);
  const suppressedQueryRef = useRef<string | null>(null);
  const onResultsRef = useRef(onResults);

  useEffect(() => {
    onResultsRef.current = onResults;
  }, [onResults]);

  const cancelPendingLookup = useCallback((handledQuery?: string) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    requestIdRef.current += 1;
    suppressedQueryRef.current = handledQuery ?? null;
  }, []);

  useEffect(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (!enabled) {
      requestIdRef.current += 1;
      suppressedQueryRef.current = null;
      return;
    }

    if (suppressedQueryRef.current !== null && query === suppressedQueryRef.current) {
      return;
    }
    suppressedQueryRef.current = null;

    const trimmed = normalizeTrimmedText(query);
    if (!trimmed) {
      requestIdRef.current += 1;
      return;
    }

    const currentRequestId = ++requestIdRef.current;

    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void (async () => {
        try {
          const res = await lookupBookCopiesApi(trimmed);
          if (requestIdRef.current === currentRequestId) {
            onResultsRef.current(res.items);
          }
        } catch {
          // Silently ignore background typing errors; explicit `"Thêm sách"` surfaces errors on `lblThongBao`.
        }
      })();
    }, debounceMs);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      requestIdRef.current += 1;
    };
  }, [debounceMs, enabled, query]);

  return { cancelPendingLookup };
}
