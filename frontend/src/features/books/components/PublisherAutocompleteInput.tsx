import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Building2, Check } from "lucide-react";
import { Input } from "@/components/ui/input";
import { UI_STRINGS } from "@/constants/ui-strings";
import { cn } from "@/lib/utils";
import {
  compareVietnameseAlpha,
  matchesVietnameseSearch,
  normalizeCollapsedWhitespace,
} from "@/lib/validation";

interface PublisherAutocompleteInputProps {
  id: string;
  "data-testid"?: string;
  value: string;
  onChange: (nextValue: string) => void;
  onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  placeholder?: string;
  disabled?: boolean;
  maxLength?: number;
  className?: string;
  /** Publishers belonging to the currently selected book title (prioritized at top). */
  preferredPublishers?: string[];
  /** All distinct publishers known in the library catalog. */
  allPublishers?: string[];
}

interface PopoverCoords {
  top: number;
  left: number;
  width: number;
}

function deduplicateSorted(values: string[]): string[] {
  const seen = new Map<string, string>();
  for (const raw of values) {
    const clean = normalizeCollapsedWhitespace(raw);
    if (!clean) {
      continue;
    }
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, clean);
    }
  }
  return [...seen.values()].sort(compareVietnameseAlpha);
}

/**
 * Free-text publisher input with Vietnamese-accent-tolerant autocomplete suggestions
 * rendered via a fixed-position portal so popovers never clip inside dialogs or tables.
 * Users may pick a suggested publisher or freely type any brand-new publisher name.
 */
export function PublisherAutocompleteInput({
  id,
  "data-testid": dataTestId,
  value,
  onChange,
  onKeyDown,
  placeholder,
  disabled = false,
  maxLength = 100,
  className,
  preferredPublishers = [],
  allPublishers = [],
}: PublisherAutocompleteInputProps) {
  const b = UI_STRINGS.books;
  const inputRef = useRef<HTMLInputElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);

  const { preferredFiltered, otherFiltered, flatItems, exactMatchExists } = useMemo(() => {
    const prefUnique = deduplicateSorted(preferredPublishers);
    const prefKeys = new Set(prefUnique.map((p) => p.toLowerCase()));
    const otherUnique = deduplicateSorted(allPublishers).filter(
      (p) => !prefKeys.has(p.toLowerCase())
    );

    const trimmedQuery = isTyping ? value.trim() : "";
    const prefMatches = trimmedQuery
      ? prefUnique.filter((p) => matchesVietnameseSearch(p, trimmedQuery))
      : prefUnique;
    const otherMatches = trimmedQuery
      ? otherUnique.filter((p) => matchesVietnameseSearch(p, trimmedQuery))
      : otherUnique;

    const normalizedLower = normalizeCollapsedWhitespace(value).toLowerCase();
    const hasExact =
      normalizedLower.length > 0 &&
      (prefUnique.some((p) => p.toLowerCase() === normalizedLower) ||
        otherUnique.some((p) => p.toLowerCase() === normalizedLower));

    return {
      preferredFiltered: prefMatches,
      otherFiltered: otherMatches,
      flatItems: [...prefMatches, ...otherMatches],
      exactMatchExists: hasExact,
    };
  }, [allPublishers, isTyping, preferredPublishers, value]);

  const hasAnyCatalogSuggestions =
    preferredPublishers.length > 0 || allPublishers.length > 0;
  const showNewPublisherHint =
    normalizeCollapsedWhitespace(value).length > 0 && !exactMatchExists;
  const shouldRenderPopover =
    isOpen &&
    !disabled &&
    hasAnyCatalogSuggestions &&
    (flatItems.length > 0 || showNewPublisherHint);

  const updateCoords = useCallback(() => {
    const el = inputRef.current;
    if (!el) {
      return;
    }
    const rect = el.getBoundingClientRect();
    setCoords({
      top: rect.bottom + 4,
      left: rect.left,
      width: Math.max(rect.width, 220),
    });
  }, []);

  useLayoutEffect(() => {
    if (!shouldRenderPopover) {
      return;
    }
    updateCoords();
  }, [shouldRenderPopover, updateCoords, flatItems.length]);

  useEffect(() => {
    if (!shouldRenderPopover) {
      return;
    }
    const handleReposition = () => updateCoords();
    window.addEventListener("scroll", handleReposition, true);
    window.addEventListener("resize", handleReposition);
    return () => {
      window.removeEventListener("scroll", handleReposition, true);
      window.removeEventListener("resize", handleReposition);
    };
  }, [shouldRenderPopover, updateCoords]);

  useEffect(() => {
    if (disabled) {
      setIsOpen(false);
    }
  }, [disabled]);

  function selectPublisher(nextPub: string) {
    onChange(nextPub);
    setIsOpen(false);
    setIsTyping(false);
    setHighlightedIndex(-1);
  }

  function handleInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (shouldRenderPopover && flatItems.length > 0) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setHighlightedIndex((prev) =>
          prev < flatItems.length - 1 ? prev + 1 : 0
        );
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setHighlightedIndex((prev) =>
          prev > 0 ? prev - 1 : flatItems.length - 1
        );
        return;
      }
      if (event.key === "Enter" && highlightedIndex >= 0 && highlightedIndex < flatItems.length) {
        event.preventDefault();
        selectPublisher(flatItems[highlightedIndex]!);
        return;
      }
    }
    if (event.key === "Escape" && isOpen) {
      event.preventDefault();
      event.stopPropagation();
      setIsOpen(false);
      setHighlightedIndex(-1);
      return;
    }
    onKeyDown?.(event);
  }

  const normalizedValueLower = normalizeCollapsedWhitespace(value).toLowerCase();

  return (
    <div className="relative w-full">
      <Input
        ref={inputRef}
        id={id}
        data-testid={dataTestId ?? id}
        type="text"
        autoComplete="off"
        maxLength={maxLength}
        placeholder={placeholder}
        disabled={disabled}
        className={className}
        value={value}
        onFocus={() => {
          if (!disabled && hasAnyCatalogSuggestions) {
            setIsOpen(true);
            setIsTyping(false);
            setHighlightedIndex(-1);
          }
        }}
        onBlur={(event) => {
          const related = event.relatedTarget as Node | null;
          if (related && popoverRef.current?.contains(related)) {
            return;
          }
          setIsOpen(false);
          setIsTyping(false);
          setHighlightedIndex(-1);
        }}
        onKeyDown={handleInputKeyDown}
        onChange={(event) => {
          onChange(event.target.value);
          if (!disabled && hasAnyCatalogSuggestions) {
            setIsOpen(true);
            setIsTyping(true);
            setHighlightedIndex(-1);
          }
        }}
      />

      {shouldRenderPopover && coords && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={popoverRef}
              role="listbox"
              data-testid={`lstGoiYNXB-${id}`}
              style={{
                position: "fixed",
                top: coords.top,
                left: coords.left,
                width: coords.width,
              }}
              className="flat-popover z-[100] max-h-60 overflow-y-auto rounded-xl border border-slate-200/95 bg-white p-1 shadow-lg"
            >
              {preferredFiltered.length > 0 ? (
                <div>
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#2D7A62]">
                    {b.publisherSuggestTitleGroup}
                  </div>
                  {preferredFiltered.map((pub, idx) => {
                    const isHighlighted = highlightedIndex === idx;
                    const isSelected = pub.toLowerCase() === normalizedValueLower;
                    return (
                      <button
                        key={`pref-${pub}`}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          selectPublisher(pub);
                        }}
                        onMouseEnter={() => setHighlightedIndex(idx)}
                        className={cn(
                          "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer",
                          isHighlighted
                            ? "bg-[#ECF6F2] text-[#1B4D3E]"
                            : "text-slate-800 hover:bg-[#ECF6F2]/75"
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-1.5 truncate font-medium">
                          <Building2
                            className="h-3.5 w-3.5 shrink-0 text-[#2D7A62]"
                            aria-hidden="true"
                          />
                          <span className="truncate">{pub}</span>
                        </span>
                        {isSelected ? (
                          <Check className="h-3.5 w-3.5 shrink-0 text-[#2D7A62]" aria-hidden="true" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {otherFiltered.length > 0 ? (
                <div className={preferredFiltered.length > 0 ? "mt-1 border-t border-slate-100 pt-1" : undefined}>
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {b.publisherSuggestAllGroup}
                  </div>
                  {otherFiltered.map((pub, idx) => {
                    const flatIdx = preferredFiltered.length + idx;
                    const isHighlighted = highlightedIndex === flatIdx;
                    const isSelected = pub.toLowerCase() === normalizedValueLower;
                    return (
                      <button
                        key={`other-${pub}`}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          selectPublisher(pub);
                        }}
                        onMouseEnter={() => setHighlightedIndex(flatIdx)}
                        className={cn(
                          "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer",
                          isHighlighted
                            ? "bg-slate-100 text-slate-900"
                            : "text-slate-700 hover:bg-slate-50"
                        )}
                      >
                        <span className="truncate">{pub}</span>
                        {isSelected ? (
                          <Check className="h-3.5 w-3.5 shrink-0 text-[#2D7A62]" aria-hidden="true" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {showNewPublisherHint ? (
                <div className="mt-1 border-t border-slate-100 px-2.5 py-1.5 text-[11px] italic text-slate-500">
                  {b.publisherSuggestNewHint(normalizeCollapsedWhitespace(value))}
                </div>
              ) : null}
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
