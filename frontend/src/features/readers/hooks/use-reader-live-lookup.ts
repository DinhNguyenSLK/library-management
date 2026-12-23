import { useCallback, useEffect, useRef } from "react";
import {
  lookupReadersApi,
  type ReaderLookupItem,
} from "@/features/readers/api/readers-api";
import { normalizeReaderLookupQuery } from "@/lib/validation";

const DEFAULT_LOOKUP_DEBOUNCE_MS = 250;

export interface UseReaderLiveLookupOptions {
  query: string;
  enabled: boolean;
  onResults: (items: ReaderLookupItem[]) => void;
  debounceMs?: number;
}

/**
 * Debounced realtime autocomplete hook for `cboTimDocGia` (MH08, MH13, MH14, MH16).
 *
 * Previews matching readers from `GET /api/v1/readers/lookup` as the librarian types
 * without auto-selecting a reader or altering explicit `"Tìm độc giả"` button behavior.
 */
export function useReaderLiveLookup({
  query,
  enabled,
  onResults,
  debounceMs = DEFAULT_LOOKUP_DEBOUNCE_MS,
}: UseReaderLiveLookupOptions) {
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

    const normalizedQuery = normalizeReaderLookupQuery(query);
    if (!normalizedQuery) {
      requestIdRef.current += 1;
      return;
    }

    const currentRequestId = ++requestIdRef.current;

    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void (async () => {
        try {
          const res = await lookupReadersApi(normalizedQuery);
          if (requestIdRef.current === currentRequestId) {
            onResultsRef.current(res.items);
          }
        } catch {
          // Silently ignore background typing errors; explicit submit surfaces errors on `lblThongBao`.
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
