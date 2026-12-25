export type ToastVariant = "info" | "success" | "warning" | "error";

export interface ToastItem {
  id: number;
  variant: ToastVariant;
  message: string;
  title?: string;
  durationMs: number;
  createdAt: number;
}

export interface PushToastOptions {
  variant: ToastVariant;
  message: string;
  title?: string;
  durationMs?: number;
}

const MAX_VISIBLE_TOASTS = 4;

const DEFAULT_DURATIONS: Record<ToastVariant, number> = {
  success: 4000,
  info: 4000,
  warning: 5000,
  error: 5500,
};

type Listener = () => void;

let nextToastId = 1;
let toasts: ToastItem[] = [];
const listeners = new Set<Listener>();

function emitChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeToasts(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getToastSnapshot(): readonly ToastItem[] {
  return toasts;
}

/**
 * Push a floating notification toast onto the bottom-right stack.
 * Deduplicates identical `(variant, message)` emissions that are already visible
 * (including React 19 StrictMode double-effect invocation) and clears resolved
 * error/warning toasts once a subsequent success notification arrives.
 */
export function pushToast(options: PushToastOptions): number | null {
  const message = options.message.trim();
  if (!message) {
    return null;
  }

  const now = Date.now();
  const duplicate = toasts.find(
    (item) => item.variant === options.variant && item.message === message
  );
  if (duplicate) {
    return duplicate.id;
  }

  const item: ToastItem = {
    id: nextToastId++,
    variant: options.variant,
    message,
    title: options.title,
    durationMs: options.durationMs ?? DEFAULT_DURATIONS[options.variant],
    createdAt: now,
  };

  const baseStack =
    options.variant === "success"
      ? toasts.filter(
          (existing) => existing.variant !== "error" && existing.variant !== "warning"
        )
      : toasts;

  toasts = [item, ...baseStack].slice(0, MAX_VISIBLE_TOASTS);
  emitChange();
  return item.id;
}

export function dismissToast(id: number): void {
  const next = toasts.filter((item) => item.id !== id);
  if (next.length === toasts.length) {
    return;
  }
  toasts = next;
  emitChange();
}

export function clearToasts(): void {
  if (toasts.length === 0) {
    return;
  }
  toasts = [];
  emitChange();
}

export const toast = {
  success: (message: string, title?: string) =>
    pushToast({ variant: "success", message, title }),
  error: (message: string, title?: string) =>
    pushToast({ variant: "error", message, title }),
  warning: (message: string, title?: string) =>
    pushToast({ variant: "warning", message, title }),
  info: (message: string, title?: string) =>
    pushToast({ variant: "info", message, title }),
};
