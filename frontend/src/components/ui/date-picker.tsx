import { useEffect, useMemo, useRef, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { Input } from "@/components/ui/input";
import { UI_STRINGS } from "@/constants/ui-strings";
import { formatDateVN, getTodayIsoVN, parseDateVN } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { formatDateDigitsInput } from "@/lib/validation";

export interface DatePickerVNProps {
  id: string;
  "data-testid"?: string;
  value: string;
  onChange: (nextValue: string) => void;
  disabled?: boolean;
  readOnly?: boolean;
  placeholder?: string;
  className?: string;
  maxIso?: string;
  minYear?: number;
  maxYear?: number;
}

const WEEKDAY_HEADERS = UI_STRINGS.common.weekdayHeaders;
const MONTH_LABELS = UI_STRINGS.common.monthLabels;

function splitIso(iso: string): { year: number; month: number; day: number } {
  const [y, m, d] = iso.split("-").map(Number);
  return { year: y, month: m, day: d };
}

function toIso(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Controlled `dd/MM/yyyy` DatePicker (`dtp*`) combining fast keyboard entry with a Vietnamese
 * calendar popover (month/year selectors + quick today button).
 */
export function DatePickerVN({
  id,
  "data-testid": dataTestId,
  value,
  onChange,
  disabled = false,
  readOnly = false,
  placeholder = UI_STRINGS.common.datePlaceholder,
  className,
  maxIso,
  minYear = 1900,
  maxYear,
}: DatePickerVNProps) {
  const todayIso = getTodayIsoVN();
  const todayParts = splitIso(todayIso);
  const resolvedMaxYear = maxYear ?? todayParts.year + 5;

  const [open, setOpen] = useState(false);
  const selectedIso = parseDateVN(value);

  const [viewYear, setViewYear] = useState<number>(() =>
    selectedIso ? splitIso(selectedIso).year : todayParts.year
  );
  const [viewMonth, setViewMonth] = useState<number>(() =>
    selectedIso ? splitIso(selectedIso).month : todayParts.month
  );

  const containerRef = useRef<HTMLDivElement>(null);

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
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function handleToggleCalendar() {
    if (disabled || readOnly) {
      return;
    }
    if (!open) {
      const target = selectedIso ? splitIso(selectedIso) : todayParts;
      setViewYear(target.year);
      setViewMonth(target.month);
    }
    setOpen((prev) => !prev);
  }

  function handlePrevMonth() {
    if (viewMonth === 1) {
      if (viewYear > minYear) {
        setViewYear((y) => y - 1);
        setViewMonth(12);
      }
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function handleNextMonth() {
    if (viewMonth === 12) {
      if (viewYear < resolvedMaxYear) {
        setViewYear((y) => y + 1);
        setViewMonth(1);
      }
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  const calendarCells = useMemo(() => {
    const firstWeekday = new Date(Date.UTC(viewYear, viewMonth - 1, 1)).getUTCDay();
    // Convert Sunday=0..Saturday=6 into Monday-first index 0..6.
    const leadingBlanks = (firstWeekday + 6) % 7;
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth, 0)).getUTCDate();
    const cells: Array<number | null> = [];
    for (let i = 0; i < leadingBlanks; i += 1) {
      cells.push(null);
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      cells.push(d);
    }
    return cells;
  }, [viewYear, viewMonth]);

  const yearOptions = useMemo(() => {
    const years: number[] = [];
    for (let y = resolvedMaxYear; y >= minYear; y -= 1) {
      years.push(y);
    }
    return years;
  }, [minYear, resolvedMaxYear]);

  const isTodayBlocked = Boolean(maxIso && todayIso > maxIso);

  function selectDay(day: number) {
    const iso = toIso(viewYear, viewMonth, day);
    onChange(formatDateVN(iso));
    setOpen(false);
  }

  function selectToday() {
    if (isTodayBlocked) {
      return;
    }
    onChange(formatDateVN(todayIso));
    setOpen(false);
  }

  const isLocked = disabled || readOnly;

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      <Input
        id={id}
        data-testid={dataTestId ?? id}
        type="text"
        inputMode="numeric"
        maxLength={10}
        placeholder={placeholder}
        disabled={disabled}
        readOnly={readOnly}
        value={value}
        className="pr-10 tabular-nums"
        onKeyDown={(e) => {
          if (e.ctrlKey || e.metaKey || e.altKey || e.key.length > 1) {
            return;
          }
          if (!/[\d/]/.test(e.key)) {
            e.preventDefault();
          }
        }}
        onChange={(e) => onChange(formatDateDigitsInput(e.target.value, value))}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={isLocked}
        aria-label={UI_STRINGS.common.openCalendarAria}
        onClick={handleToggleCalendar}
        className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
      >
        <Calendar className="h-4 w-4" aria-hidden="true" />
      </button>

      {open && !isLocked ? (
        <div
          role="dialog"
          aria-label={UI_STRINGS.common.openCalendarAria}
          className="flat-popover absolute left-0 z-50 mt-1.5 w-72 rounded-xl border border-slate-200/90 bg-white p-3.5"
        >
          <div className="mb-2 flex items-center justify-between gap-1">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label={UI_STRINGS.common.prevMonthAria}
              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-1">
              <select
                aria-label={UI_STRINGS.common.selectMonthAria}
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                className="h-7 rounded border border-slate-200 bg-white px-1.5 text-xs font-medium text-slate-800"
              >
                {MONTH_LABELS.map((label, idx) => (
                  <option key={label} value={idx + 1}>
                    {label}
                  </option>
                ))}
              </select>
              <select
                aria-label={UI_STRINGS.common.selectYearAria}
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                className="h-7 rounded border border-slate-200 bg-white px-1.5 text-xs font-medium text-slate-800 tabular-nums"
              >
                {yearOptions.map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={handleNextMonth}
              aria-label={UI_STRINGS.common.nextMonthAria}
              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-slate-500">
            {WEEKDAY_HEADERS.map((weekday) => (
              <div key={weekday} className="py-1">
                {weekday}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {calendarCells.map((day, idx) => {
              if (day === null) {
                return <div key={`blank-${idx}`} className="h-8" />;
              }
              const cellIso = toIso(viewYear, viewMonth, day);
              const isSelected = cellIso === selectedIso;
              const isToday = cellIso === todayIso;
              const isFutureBlocked = Boolean(maxIso && cellIso > maxIso);
              return (
                <button
                  key={cellIso}
                  type="button"
                  disabled={isFutureBlocked}
                  onClick={() => selectDay(day)}
                  className={cn(
                    "h-8 w-full rounded-lg text-xs tabular-nums transition-colors cursor-pointer",
                    isSelected
                      ? "bg-[#2D7A62] font-semibold text-white"
                      : isToday
                        ? "border border-[#2D7A62] font-semibold text-[#2D7A62] hover:bg-[#ECF6F2]"
                        : "text-slate-800 hover:bg-slate-100",
                    isFutureBlocked && "cursor-not-allowed opacity-35 hover:bg-transparent"
                  )}
                >
                  {day}
                </button>
              );
            })}
          </div>

          <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2">
            <button
              type="button"
              disabled={isTodayBlocked}
              onClick={selectToday}
              className={cn(
                "text-xs font-medium text-[#2D7A62] hover:underline cursor-pointer",
                isTodayBlocked && "cursor-not-allowed opacity-40 hover:no-underline"
              )}
            >
              {UI_STRINGS.common.today}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              {UI_STRINGS.common.close}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
