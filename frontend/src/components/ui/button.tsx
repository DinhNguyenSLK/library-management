import * as React from "react";
import { createPortal } from "react-dom";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D7A62]/40 focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-50 cursor-pointer",
  {
    variants: {
      variant: {
        default:
          "bg-[#2D7A62] text-white hover:bg-[#23614E] active:bg-[#1B4D3E] shadow-[0_1px_2px_rgba(45,122,98,0.24)]",
        destructive:
          "bg-red-600 text-white hover:bg-red-700 active:bg-red-800 shadow-[0_1px_2px_rgba(220,38,38,0.2)]",
        outline:
          "border border-slate-200/95 bg-white text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900",
        secondary:
          "border border-slate-200/80 bg-slate-100/90 text-slate-800 hover:bg-slate-200/75 hover:text-slate-900",
        ghost: "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
        link: "text-[#2D7A62] underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-8 rounded-lg px-3 text-xs",
        lg: "h-11 rounded-lg px-6",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

interface TooltipCoords {
  top: number;
  left: number;
  arrowLeft: number;
  placement: "top" | "bottom";
}

interface DisabledButtonTooltipProps {
  reason: string;
  wrapperClassName: string;
  renderButton: (tooltipId: string | undefined) => React.ReactNode;
}

/**
 * Portal-rendered hover tooltip for disabled buttons so `disabled:pointer-events-none`
 * and table `overflow-hidden` / `overflow-x-auto` containers never suppress or clip
 * the disabled reason.
 */
function DisabledButtonTooltip({
  reason,
  wrapperClassName,
  renderButton,
}: DisabledButtonTooltipProps) {
  const [isOpen, setIsOpen] = React.useState(false);
  const [coords, setCoords] = React.useState<TooltipCoords | null>(null);
  const wrapperRef = React.useRef<HTMLSpanElement>(null);
  const tooltipRef = React.useRef<HTMLDivElement>(null);
  const tooltipId = React.useId();

  React.useLayoutEffect(() => {
    if (!isOpen) {
      return;
    }

    const updatePosition = () => {
      const wrapperEl = wrapperRef.current;
      const tipEl = tooltipRef.current;
      if (!wrapperEl || !tipEl) {
        return;
      }
      const rect = wrapperEl.getBoundingClientRect();
      const tipRect = tipEl.getBoundingClientRect();
      const viewportW = window.innerWidth;
      const margin = 12;
      const gap = 8;

      const buttonCenterX = rect.left + rect.width / 2;
      const placement: "top" | "bottom" =
        rect.top >= tipRect.height + gap + margin ? "top" : "bottom";
      const top =
        placement === "top"
          ? Math.max(margin, rect.top - tipRect.height - gap)
          : rect.bottom + gap;
      const idealLeft = buttonCenterX - tipRect.width / 2;
      const maxLeft = Math.max(margin, viewportW - tipRect.width - margin);
      const left = Math.min(Math.max(idealLeft, margin), maxLeft);
      const arrowLeft = Math.min(
        Math.max(buttonCenterX - left, 12),
        Math.max(12, tipRect.width - 12)
      );

      setCoords({ top, left, arrowLeft, placement });
    };

    updatePosition();

    const handleDismiss = () => setIsOpen(false);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    };

    window.addEventListener("scroll", handleDismiss, true);
    window.addEventListener("resize", handleDismiss);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("scroll", handleDismiss, true);
      window.removeEventListener("resize", handleDismiss);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, reason]);

  return (
    <span
      ref={wrapperRef}
      data-disabled-tooltip-wrapper="true"
      className={wrapperClassName}
      onMouseEnter={() => setIsOpen(true)}
      onMouseLeave={() => setIsOpen(false)}
    >
      {renderButton(isOpen ? tooltipId : undefined)}
      {isOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={tooltipRef}
              id={tooltipId}
              role="tooltip"
              data-testid="btn-disabled-tooltip"
              style={
                coords
                  ? { top: coords.top, left: coords.left }
                  : { top: -9999, left: -9999, visibility: "hidden" }
              }
              className="pointer-events-none fixed z-[9999] max-w-xs rounded-lg border border-slate-700/90 bg-slate-900 px-3 py-2 text-left text-xs leading-relaxed font-normal text-white shadow-lg print:hidden"
            >
              <span>{reason}</span>
              {coords ? (
                <span
                  aria-hidden="true"
                  style={{ left: coords.arrowLeft }}
                  className={cn(
                    "absolute h-2 w-2 -translate-x-1/2 rotate-45 border-slate-700/90 bg-slate-900",
                    coords.placement === "top"
                      ? "-bottom-1 border-r border-b"
                      : "-top-1 border-t border-l"
                  )}
                />
              ) : null}
            </div>,
            document.body
          )
        : null}
    </span>
  );
}

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, disabled, title, ...props }, ref) => {
    if (asChild) {
      return (
        <Slot
          className={cn(buttonVariants({ variant, size, className }))}
          ref={ref}
          {...props}
        />
      );
    }

    const trimmedTitle = typeof title === "string" ? title.trim() : "";
    if (!disabled || !trimmedTitle) {
      return (
        <button
          className={cn(buttonVariants({ variant, size, className }))}
          ref={ref}
          disabled={disabled}
          title={title}
          {...props}
        />
      );
    }

    const wrapperClassName = cn(
      "inline-flex cursor-not-allowed",
      typeof className === "string" && /\bw-full\b/.test(className) && "w-full",
      typeof className === "string" && /\bshrink-0\b/.test(className) && "shrink-0"
    );

    return (
      <DisabledButtonTooltip
        reason={trimmedTitle}
        wrapperClassName={wrapperClassName}
        renderButton={(tooltipId) => (
          <button
            className={cn(buttonVariants({ variant, size, className }))}
            ref={ref}
            disabled={disabled}
            title={title}
            aria-describedby={tooltipId ?? props["aria-describedby"]}
            {...props}
          />
        )}
      />
    );
  }
);
Button.displayName = "Button";
