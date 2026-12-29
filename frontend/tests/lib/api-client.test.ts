import { afterEach, describe, expect, it, vi } from "vitest";
import {
  apiDownloadBlob,
  ApiError,
  apiRequest,
  registerApiInterceptors,
} from "@/lib/api-client";
import { UI_STRINGS } from "@/constants/ui-strings";

function makeJsonResponse(
  status: number,
  payload: unknown,
  headers: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json",
      ...headers,
    },
  });
}

describe("api-client HTTP wrapper and interceptors", () => {
  let unregisterInterceptors: (() => void) | null = null;

  afterEach(() => {
    unregisterInterceptors?.();
    unregisterInterceptors = null;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe("apiRequest", () => {
    it("sends credentials: include, serializes JSON body, and parses JSON response", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        makeJsonResponse(200, { ok: true, id: 42 })
      );
      vi.stubGlobal("fetch", fetchMock);

      const data = await apiRequest<{ ok: boolean; id: number }>("/readers", {
        method: "POST",
        body: { full_name: "Nguyễn Văn A" },
      });

      expect(data).toEqual({ ok: true, id: 42 });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toMatch(/\/api\/v1\/readers$/);
      expect(init.credentials).toBe("include");
      expect(init.method).toBe("POST");
      expect(init.body).toBe(JSON.stringify({ full_name: "Nguyễn Văn A" }));
      expect((init.headers as Headers).get("Content-Type")).toBe("application/json");
    });

    it("handles 401 by invoking onUnauthorized and skips hook when skipAuthRedirect is true", async () => {
      const onUnauthorized = vi.fn();
      unregisterInterceptors = registerApiInterceptors({ onUnauthorized });

      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          makeJsonResponse(401, {
            code: "SESSION_EXPIRED",
            message: "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại",
          })
        )
        .mockResolvedValueOnce(
          makeJsonResponse(401, {
            code: "INVALID_CREDENTIALS",
            message: "Tên đăng nhập hoặc mật khẩu không đúng",
          })
        );
      vi.stubGlobal("fetch", fetchMock);

      await expect(apiRequest("/readers")).rejects.toMatchObject({
        name: "ApiError",
        status: 401,
        code: "SESSION_EXPIRED",
        message: "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại",
      });
      expect(onUnauthorized).toHaveBeenCalledTimes(1);
      expect(onUnauthorized).toHaveBeenCalledWith(
        "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại"
      );

      await expect(
        apiRequest("/auth/login", { method: "POST", skipAuthRedirect: true })
      ).rejects.toMatchObject({
        status: 401,
        code: "INVALID_CREDENTIALS",
      });
      expect(onUnauthorized).toHaveBeenCalledTimes(1);
    });

    it("handles 403 by invoking onForbidden and skips hook when skipForbiddenRedirect is true", async () => {
      const onForbidden = vi.fn();
      unregisterInterceptors = registerApiInterceptors({ onForbidden });

      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          makeJsonResponse(403, {
            code: "FORBIDDEN",
            message: "Bạn không có quyền thực hiện chức năng này",
          })
        )
        .mockResolvedValueOnce(makeJsonResponse(403, {}));
      vi.stubGlobal("fetch", fetchMock);

      await expect(apiRequest("/admin/accounts")).rejects.toMatchObject({
        status: 403,
        code: "FORBIDDEN",
        message: "Bạn không có quyền thực hiện chức năng này",
      });
      expect(onForbidden).toHaveBeenCalledTimes(1);
      expect(onForbidden).toHaveBeenCalledWith(
        "Bạn không có quyền thực hiện chức năng này"
      );

      await expect(
        apiRequest("/admin/accounts", { skipForbiddenRedirect: true })
      ).rejects.toMatchObject({
        status: 403,
        code: "HTTP_403",
        message: UI_STRINGS.errors.forbidden,
      });
      expect(onForbidden).toHaveBeenCalledTimes(1);
    });

    it("preserves ApiError code, message, and details on 409 conflicts", async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        makeJsonResponse(409, {
          code: "FINE_DEBT_CHANGED",
          message: "Số tiền thu không được vượt quá tổng nợ hiện tại",
          details: { current_debt: 3500, reader_id: 5 },
        })
      );
      vi.stubGlobal("fetch", fetchMock);

      try {
        await apiRequest("/circulation/fines", { method: "POST", body: {} });
        expect.fail("Expected apiRequest to throw ApiError");
      } catch (err) {
        expect(err).toBeInstanceOf(ApiError);
        const apiErr = err as ApiError;
        expect(apiErr.status).toBe(409);
        expect(apiErr.code).toBe("FINE_DEBT_CHANGED");
        expect(apiErr.message).toBe(
          "Số tiền thu không được vượt quá tổng nợ hiện tại"
        );
        expect(apiErr.details).toEqual({ current_debt: 3500, reader_id: 5 });
      }
    });

    it("handles 500 JSON errors, non-JSON error responses, and network failures cleanly", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          makeJsonResponse(500, {
            code: "INTERNAL_ERROR",
            message: "Lỗi cơ sở dữ liệu",
          })
        )
        .mockResolvedValueOnce(
          new Response("<html>502 Bad Gateway</html>", {
            status: 502,
            headers: { "content-type": "text/html" },
          })
        )
        .mockRejectedValueOnce(new TypeError("Failed to fetch"));
      vi.stubGlobal("fetch", fetchMock);

      await expect(apiRequest("/settings")).rejects.toMatchObject({
        status: 500,
        code: "INTERNAL_ERROR",
        message: "Lỗi cơ sở dữ liệu",
      });

      await expect(apiRequest("/settings")).rejects.toMatchObject({
        status: 502,
        code: "HTTP_502",
        message: UI_STRINGS.errors.unexpectedError,
      });

      await expect(apiRequest("/settings")).rejects.toMatchObject({
        status: 0,
        code: "NETWORK_ERROR",
        message: UI_STRINGS.errors.networkError,
      });
    });
  });

  describe("apiDownloadBlob", () => {
    it("parses RFC 5987 UTF-8 Vietnamese filename and fallback plain filename", async () => {
      const encodedVnName = encodeURIComponent("Báo_cáo_mượn_sách_05_2026.xlsx");
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          new Response("xlsx-1", {
            status: 200,
            headers: {
              "content-type":
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              "content-disposition": `attachment; filename="fallback.xlsx"; filename*=UTF-8''${encodedVnName}`,
            },
          })
        )
        .mockResolvedValueOnce(
          new Response("xlsx-2", {
            status: 200,
            headers: {
              "content-disposition": 'attachment; filename="BM10_2_20_05_2026.xlsx"',
            },
          })
        )
        .mockResolvedValueOnce(new Response("xlsx-3", { status: 200 }));
      vi.stubGlobal("fetch", fetchMock);

      const first = await apiDownloadBlob("/reports/borrows-by-genre/export");
      expect(first.filename).toBe("Báo_cáo_mượn_sách_05_2026.xlsx");
      expect(Object.prototype.toString.call(first.blob)).toBe("[object Blob]");
      expect(first.blob.size).toBe(6);
      expect(first.blob.type).toBe(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe("include");

      const second = await apiDownloadBlob("/reports/overdue-books/export");
      expect(second.filename).toBe("BM10_2_20_05_2026.xlsx");

      const third = await apiDownloadBlob("/reports/raw");
      expect(third.filename).toBeNull();
    });

    it("triggers onUnauthorized/onForbidden on 401/403 and handles network errors", async () => {
      const onUnauthorized = vi.fn();
      const onForbidden = vi.fn();
      unregisterInterceptors = registerApiInterceptors({
        onUnauthorized,
        onForbidden,
      });

      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          makeJsonResponse(401, {
            code: "UNAUTHORIZED",
            message: "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại",
          })
        )
        .mockResolvedValueOnce(
          makeJsonResponse(403, {
            code: "FORBIDDEN",
            message: "Bạn không có quyền xuất báo cáo",
          })
        )
        .mockRejectedValueOnce(new Error("Network down"));
      vi.stubGlobal("fetch", fetchMock);

      await expect(
        apiDownloadBlob("/reports/borrows-by-genre/export")
      ).rejects.toMatchObject({ status: 401, code: "UNAUTHORIZED" });
      expect(onUnauthorized).toHaveBeenCalledWith(
        "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại"
      );

      await expect(
        apiDownloadBlob("/reports/borrows-by-genre/export")
      ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
      expect(onForbidden).toHaveBeenCalledWith("Bạn không có quyền xuất báo cáo");

      await expect(
        apiDownloadBlob("/reports/borrows-by-genre/export")
      ).rejects.toMatchObject({
        status: 0,
        code: "NETWORK_ERROR",
        message: UI_STRINGS.errors.networkError,
      });
    });
  });
});
