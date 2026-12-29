import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { UI_STRINGS } from "@/constants/ui-strings";
import { cn } from "@/lib/utils";
import { matchesVietnameseSearch } from "@/lib/validation";

export interface SearchableComboboxOption {
  value: string;
  label: string;
  sublabel?: string;
  searchText?: string;
}

export interface SearchableComboboxProps {
  id: string;
  "data-testid"?: string;
  options: readonly SearchableComboboxOption[];
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
  allOptionLabel?: string;
  emptyMessage?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Keyboard-friendly searchable combobox (`cbo*` with fast filtering across 100+ catalog items).
 * Preserves the report control ID directly on the text input for label binding and testing.
 */
export function SearchableCombobox({
  id,
  "data-testid": dataTestId,
  options,
  value,
  onChange,
  placeholder = UI_STRINGS.common.comboboxPlaceholder,
  allOptionLabel,
  emptyMessage = UI_STRINGS.common.comboboxEmptyMessage,
  disabled = false,
  className,
}: SearchableComboboxProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  );

  const displayText = isTyping
    ? query
    : selectedOption
      ? selectedOption.label
      : allOptionLabel && value === ""
        ? ""
        : "";

  const effectivePlaceholder =
    !selectedOption && allOptionLabel ? allOptionLabel : placeholder;

  const filteredOptions = useMemo(() => {
    const trimmed = query.normalize("NFC").trim();
    if (!isTyping || !trimmed) {
      return options;
    }
    return options.filter((opt) => {
      const haystack = `${opt.label} ${opt.sublabel ?? ""} ${opt.searchText ?? ""}`;
      return matchesVietnameseSearch(haystack, trimmed);
    });
  }, [isTyping, options, query]);

  const visibleEntries = useMemo(() => {
    const entries: Array<{ value: string; optionId: string }> = [];
    if (allOptionLabel) {
      entries.push({ value: "", optionId: `${id}-option-all` });
    }
    for (const opt of filteredOptions) {
      entries.push({ value: opt.value, optionId: `${id}-option-${opt.value}` });
    }
    return entries;
  }, [allOptionLabel, filteredOptions, id]);

  const effectiveHighlightedIndex =
    open && highlightedIndex >= 0 && highlightedIndex < visibleEntries.length
      ? highlightedIndex
      : -1;

  const activeDescendantId =
    effectiveHighlightedIndex >= 0
      ? visibleEntries[effectiveHighlightedIndex]?.optionId
      : undefined;

  useEffect(() => {
    if (!open) {
      return;
    }
    function handleOutsideClick(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
        setIsTyping(false);
        setQuery("");
        setHighlightedIndex(-1);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [open]);

  useEffect(() => {
    if (open && effectiveHighlightedIndex >= 0) {
      optionRefs.current[effectiveHighlightedIndex]?.scrollIntoView?.({
        block: "nearest",
      });
    }
  }, [open, effectiveHighlightedIndex]);

  function selectValue(nextValue: string) {
    onChange(nextValue);
    setOpen(false);
    setIsTyping(false);
    setQuery("");
    setHighlightedIndex(-1);
  }

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      <div className="relative">
        <Input
          id={id}
          data-testid={dataTestId ?? id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={open ? `${id}-listbox` : undefined}
          aria-activedescendant={activeDescendantId}
          autoComplete="off"
          disabled={disabled}
          placeholder={effectivePlaceholder}
          value={displayText}
          className="pr-14"
          onFocus={() => {
            if (!disabled) {
              setOpen(true);
              setHighlightedIndex(-1);
            }
          }}
          onChange={(e) => {
            const nextText = e.target.value;
            setQuery(nextText);
            setIsTyping(true);
            setOpen(true);
            setHighlightedIndex(-1);
            if (!nextText.trim() && value !== "") {
              onChange("");
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              if (!open) {
                setOpen(true);
                setHighlightedIndex(visibleEntries.length > 0 ? 0 : -1);
              } else if (visibleEntries.length > 0) {
                setHighlightedIndex((prev) =>
                  prev < 0 || prev >= visibleEntries.length - 1 ? 0 : prev + 1
                );
              }
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              if (!open) {
                setOpen(true);
                setHighlightedIndex(
                  visibleEntries.length > 0 ? visibleEntries.length - 1 : -1
                );
              } else if (visibleEntries.length > 0) {
                setHighlightedIndex((prev) =>
                  prev <= 0 ? visibleEntries.length - 1 : prev - 1
                );
              }
            } else if (e.key === "Escape") {
              setOpen(false);
              setIsTyping(false);
              setQuery("");
              setHighlightedIndex(-1);
            } else if (e.key === "Enter" && open) {
              e.preventDefault();
              if (
                effectiveHighlightedIndex >= 0 &&
                visibleEntries[effectiveHighlightedIndex]
              ) {
                selectValue(visibleEntries[effectiveHighlightedIndex].value);
              } else if (filteredOptions.length > 0) {
                selectValue(filteredOptions[0].value);
              } else if (allOptionLabel && !query.trim()) {
                selectValue("");
              }
            }
          }}
        />
        <div className="absolute inset-y-0 right-0 flex items-center gap-0.5 pr-2">
          {value && !disabled ? (
            <button
              type="button"
              tabIndex={-1}
              aria-label={UI_STRINGS.common.comboboxClearAria}
              data-testid={`${id}-clear`}
              onClick={() => selectValue("")}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            aria-label={UI_STRINGS.common.comboboxToggleAria}
            onClick={() => {
              if (!disabled) {
                setOpen((prev) => !prev);
                setIsTyping(false);
                setQuery("");
                setHighlightedIndex(-1);
              }
            }}
            className="rounded p-1 text-slate-400 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
          >
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {open && !disabled ? (
        <ul
          id={`${id}-listbox`}
          role="listbox"
          data-testid={`${id}-listbox`}
          className="flat-popover absolute left-0 z-50 mt-1.5 max-h-60 w-full divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200/90 bg-white p-1"
        >
          {allOptionLabel ? (
            <li>
              <button
                ref={(el) => {
                  optionRefs.current[0] = el;
                }}
                id={`${id}-option-all`}
                type="button"
                role="option"
                aria-selected={value === ""}
                data-testid={`${id}-option-all`}
                className={cn(
                  "flex w-full items-center rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-[#ECF6F2]/70 cursor-pointer",
                  value === "" && "bg-[#ECF6F2] font-semibold text-[#1B4D3E]",
                  effectiveHighlightedIndex === 0 && "bg-[#ECF6F2]"
                )}
                onMouseEnter={() => setHighlightedIndex(0)}
                onClick={() => selectValue("")}
              >
                {allOptionLabel}
              </button>
            </li>
          ) : null}

          {filteredOptions.length === 0 ? (
            <li className="px-3 py-2.5 text-center text-xs text-slate-500">
              {emptyMessage}
            </li>
          ) : (
            filteredOptions.map((opt, idx) => {
              const entryIndex = allOptionLabel ? idx + 1 : idx;
              const isSelected = opt.value === value;
              const isHighlighted = effectiveHighlightedIndex === entryIndex;
              return (
                <li key={opt.value}>
                  <button
                    ref={(el) => {
                      optionRefs.current[entryIndex] = el;
                    }}
                    id={`${id}-option-${opt.value}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-testid={`${id}-option-${opt.value}`}
                    className={cn(
                      "flex w-full flex-col rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-[#ECF6F2]/70 cursor-pointer",
                      isSelected && "bg-[#ECF6F2] font-semibold text-[#1B4D3E]",
                      isHighlighted && "bg-[#ECF6F2]"
                    )}
                    onMouseEnter={() => setHighlightedIndex(entryIndex)}
                    onClick={() => selectValue(opt.value)}
                  >
                    <span className="truncate text-slate-900">{opt.label}</span>
                    {opt.sublabel ? (
                      <span className="truncate text-xs text-slate-500">
                        {opt.sublabel}
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      ) : null}
    </div>
  );
}
