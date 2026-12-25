import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from "lucide-react";
import { UI_STRINGS } from "@/constants/ui-strings";
import {
  dismissToast,
  getToastSnapshot,
  subscribeToasts,
  type ToastItem,
  type ToastVariant,
} from "@/lib/toast-store";
import { cn } from "@/lib/utils";

const TOAST_STYLES: Record<
  ToastVariant,
  {
    cardClass: string;
    iconWrapClass: string;
    titleClass: string;
    Icon: typeof CheckCircle2;
  }
> = {
  success: {
    cardClass: "border-emerald-200/90 border-l-emerald-600",
    iconWrapClass: "bg-emerald-50 text-emerald-600",
    titleClass: "text-emerald-900",
    Icon: CheckCircle2,
  },
  error: {
    cardClass: "border-red-200/90 border-l-red-600",
    iconWrapClass: "bg-red-50 text-red-600",
    titleClass: "text-red-900",
    Icon: AlertCircle,
  },
  warning: {
    cardClass: "border-amber-200/90 border-l-amber-500",
    iconWrapClass: "bg-amber-50 text-amber-600",
    titleClass: "text-amber-950",
    Icon: AlertTriangle,
  },
  info: {
    cardClass: "border-[#BFE0D4] border-l-[#2D7A62]",
    iconWrapClass: "bg-[#ECF6F2] text-[#2D7A62]",
    titleClass: "text-[#1B4D3E]",
    Icon: Info,
  },
};

function ToastCard({ item }: { item: ToastItem }) {
  const [isPaused, setIsPaused] = useState(false);
  const remainingRef = useRef(item.durationMs);
  const startedAtRef = useRef<number>(Date.now());

  useEffect(() => {
    if (isPaused) {
      return;
    }

    startedAtRef.current = Date.now();
    const timer = window.setTimeout(() => {
      dismissToast(item.id);
    }, Math.max(0, remainingRef.current));

    return () => {
      window.clearTimeout(timer);
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
    };
  }, [isPaused, item.id]);

  const style = TOAST_STYLES[item.variant];
  const Icon = style.Icon;
  const resolvedTitle = item.title ?? UI_STRINGS.toast.titles[item.variant];

  return (
    <div
      role="status"
      aria-live={item.variant === "error" ? "assertive" : "polite"}
      data-testid={`toastItem-${item.variant}`}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      className={cn(
        "toast-enter flat-popover pointer-events-auto flex items-start gap-3 rounded-xl border border-l-4 bg-white/95 px-3.5 py-3 backdrop-blur-xs",
        style.cardClass
      )}
    >
      <div
        className={cn(
          "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
          style.iconWrapClass
        )}
      >
        <Icon className="h-4 w-4" aria-hidden="true" />
      </div>

      <div className="min-w-0 flex-1 space-y-0.5">
        <p className={cn("text-xs font-semibold leading-tight", style.titleClass)}>
          {resolvedTitle}
        </p>
        <p className="text-[13px] leading-snug text-slate-700 break-words">
          {item.message}
        </p>
      </div>

      <button
        type="button"
        data-testid={`butDongToast-${item.id}`}
        aria-label={UI_STRINGS.toast.dismissAria}
        onClick={() => dismissToast(item.id)}
        className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Floating bottom-right toast stack shared across all 36 screens (`MH01`–`MH36`).
 * Automatically hidden during `@media print` (`print:hidden`).
 */
export function Toaster() {
  const items = useSyncExternalStore(
    subscribeToasts,
    getToastSnapshot,
    getToastSnapshot
  );

  if (items.length === 0) {
    return null;
  }

  return (
    <div
      role="region"
      aria-label={UI_STRINGS.toast.regionAria}
      data-testid="toastViewport"
      className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(24rem,calc(100vw-2rem))] flex-col-reverse gap-2.5 print:hidden"
    >
      {items.map((item) => (
        <ToastCard key={item.id} item={item} />
      ))}
    </div>
  );
}
