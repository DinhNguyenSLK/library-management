import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { UI_STRINGS } from "@/constants/ui-strings";
import { cn } from "@/lib/utils";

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
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [isTyping, setIsTyping] = useState(false);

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
    const trimmed = query.trim().toLowerCase();
    if (!isTyping || !trimmed) {
      return options;
    }
    return options.filter((opt) => {
      const haystack = `${opt.label} ${opt.sublabel ?? ""} ${opt.searchText ?? ""}`.toLowerCase();
      return haystack.includes(trimmed);
    });
  }, [isTyping, options, query]);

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
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [open]);

  function selectValue(nextValue: string) {
    onChange(nextValue);
    setOpen(false);
    setIsTyping(false);
    setQuery("");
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
          autoComplete="off"
          disabled={disabled}
          placeholder={effectivePlaceholder}
          value={displayText}
          className="pr-14"
          onFocus={() => {
            if (!disabled) {
              setOpen(true);
            }
          }}
          onChange={(e) => {
            const nextText = e.target.value;
            setQuery(nextText);
            setIsTyping(true);
            setOpen(true);
            if (!nextText.trim() && value !== "") {
              onChange("");
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setOpen(false);
              setIsTyping(false);
              setQuery("");
            } else if (e.key === "Enter" && open) {
              e.preventDefault();
              if (filteredOptions.length > 0) {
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
          role="listbox"
          data-testid={`${id}-listbox`}
          className="absolute left-0 z-50 mt-1 max-h-60 w-full divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200 bg-white shadow-lg"
        >
          {allOptionLabel ? (
            <li>
              <button
                type="button"
                role="option"
                aria-selected={value === ""}
                data-testid={`${id}-option-all`}
                className={cn(
                  "flex w-full items-center px-3 py-2 text-left text-sm hover:bg-blue-50 cursor-pointer",
                  value === "" && "bg-slate-50 font-semibold text-[#1E3A5F]"
                )}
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
            filteredOptions.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <li key={opt.value}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-testid={`${id}-option-${opt.value}`}
                    className={cn(
                      "flex w-full flex-col px-3 py-2 text-left text-sm hover:bg-blue-50 cursor-pointer",
                      isSelected && "bg-blue-50/70 font-semibold text-[#1E3A5F]"
                    )}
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
