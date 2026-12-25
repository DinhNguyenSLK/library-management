import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { pushToast } from "@/lib/toast-store";
import { cn } from "@/lib/utils";

const alertVariants = cva(
  "relative flex w-full items-start gap-2.5 rounded-xl border px-4 py-3 text-sm leading-relaxed",
  {
    variants: {
      variant: {
        info: "border-[#C7E3D8] bg-[#F2F9F6] text-slate-700",
        success: "border-emerald-200/90 bg-emerald-50/85 text-emerald-800",
        warning: "border-amber-200/90 bg-amber-50/85 text-amber-900",
        error: "border-red-200/90 bg-red-50/85 text-red-700",
      },
    },
    defaultVariants: {
      variant: "info",
    },
  }
);

const ALERT_ICONS = {
  info: { Icon: Info, className: "text-[#2D7A62]" },
  success: { Icon: CheckCircle2, className: "text-emerald-600" },
  warning: { Icon: AlertTriangle, className: "text-amber-600" },
  error: { Icon: AlertCircle, className: "text-red-600" },
} as const;

function extractAlertText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractAlertText).join("");
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractAlertText(node.props.children);
  }
  return "";
}

export interface AlertProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof alertVariants> {
  /** Suppress floating top-right toast mirroring (e.g. keystroke-only live checks). */
  silentToast?: boolean;
}

export const Alert = React.forwardRef<HTMLDivElement, AlertProps>(
  ({ className, variant = "info", silentToast = false, id, children, ...props }, ref) => {
    const resolvedVariant = variant ?? "info";
    const { Icon, className: iconClassName } = ALERT_ICONS[resolvedVariant];
    const messageText = extractAlertText(children).trim();
    const shouldToast =
      !silentToast &&
      Boolean(id?.startsWith("lblThongBao")) &&
      resolvedVariant !== "info" &&
      messageText.length > 0;

    React.useEffect(() => {
      if (!shouldToast) {
        return;
      }
      pushToast({ variant: resolvedVariant, message: messageText });
    }, [messageText, resolvedVariant, shouldToast]);

    return (
      <div
        ref={ref}
        id={id}
        role="alert"
        className={cn(alertVariants({ variant: resolvedVariant }), className)}
        {...props}
      >
        <Icon
          className={cn("mt-0.5 h-4 w-4 shrink-0", iconClassName)}
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    );
  }
);
Alert.displayName = "Alert";
