import { UI_STRINGS } from "@/constants/ui-strings";

const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, "") ||
  "http://localhost:8000/api/v1";

export interface ErrorEnvelope {
  code?: string;
  message?: string;
  details?: Record<string, unknown>;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface InterceptorHooks {
  onUnauthorized?: (message: string) => void;
  onForbidden?: (message: string) => void;
}

const hooks: InterceptorHooks = {};

export function registerApiInterceptors(nextHooks: InterceptorHooks): () => void {
  hooks.onUnauthorized = nextHooks.onUnauthorized;
  hooks.onForbidden = nextHooks.onForbidden;
  return () => {
    hooks.onUnauthorized = undefined;
    hooks.onForbidden = undefined;
  };
}

export interface ApiRequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  /** Skip global `401` redirect handler (e.g., login & initial `/auth/me` session probe). */
  skipAuthRedirect?: boolean;
  /** Skip global `403` redirect handler when caller handles it directly. */
  skipForbiddenRedirect?: boolean;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const {
    body,
    headers,
    skipAuthRedirect = false,
    skipForbiddenRedirect = false,
    ...rest
  } = options;

  const url = `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;
  const requestHeaders = new Headers(headers);
  if (body !== undefined && !requestHeaders.has("Content-Type")) {
    requestHeaders.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(url, {
      ...rest,
      headers: requestHeaders,
      credentials: "include",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", UI_STRINGS.errors.networkError);
  }

  let parsedBody: unknown = null;
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      parsedBody = await response.json();
    } catch {
      parsedBody = null;
    }
  }

  if (!response.ok) {
    const envelope = (parsedBody ?? {}) as ErrorEnvelope;
    const code = envelope.code ?? `HTTP_${response.status}`;
    const fallbackMessage =
      response.status === 401
        ? UI_STRINGS.errors.sessionExpired
        : response.status === 403
          ? UI_STRINGS.errors.forbidden
          : UI_STRINGS.errors.unexpectedError;
    const message = envelope.message || fallbackMessage;
    const details = envelope.details ?? {};

    if (response.status === 401 && !skipAuthRedirect) {
      hooks.onUnauthorized?.(message);
    } else if (response.status === 403 && !skipForbiddenRedirect) {
      hooks.onForbidden?.(message);
    }

    throw new ApiError(response.status, code, message, details);
  }

  return parsedBody as T;
}
