import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Alert } from "@/components/ui/alert";
import { Toaster } from "@/components/ui/toaster";
import { clearToasts, pushToast } from "@/lib/toast-store";

describe("Floating bottom-right Toast notifications and Alert bridge", () => {
  beforeEach(() => {
    clearToasts();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    clearToasts();
  });

  it("mirrors lblThongBao/lblThongBaoLoi alerts to bottom-right Toaster while ignoring static, info, and silent alerts", () => {
    render(
      <div>
        <Toaster />
        <Alert variant="info">Chính sách tĩnh không có ID</Alert>
        <Alert id="lblCanhBaoXoa" variant="warning">
          Cảnh báo xóa cố định
        </Alert>
        <Alert id="lblThongBao" variant="info">
          Tìm thấy 5 độc giả
        </Alert>
        <Alert id="lblThongBao" variant="error" silentToast>
          Email đang gõ dở
        </Alert>
        <Alert id="lblThongBao" variant="success">
          Lập thẻ độc giả thành công
        </Alert>
        <Alert id="lblThongBaoLoi" variant="error">
          Tên đăng nhập hoặc mật khẩu không đúng
        </Alert>
      </div>
    );

    const viewport = screen.getByTestId("toastViewport");
    expect(viewport.className).toContain("fixed");
    expect(viewport.className).toContain("bottom-4");
    expect(viewport.className).toContain("right-4");
    expect(viewport.className).toContain("flex-col-reverse");
    expect(viewport.className).toContain("print:hidden");

    expect(screen.getByTestId("toastItem-success")).toHaveTextContent(
      "Lập thẻ độc giả thành công"
    );
    expect(screen.getByTestId("toastItem-error")).toHaveTextContent(
      "Tên đăng nhập hoặc mật khẩu không đúng"
    );
    expect(viewport).not.toHaveTextContent("Chính sách tĩnh không có ID");
    expect(viewport).not.toHaveTextContent("Cảnh báo xóa cố định");
    expect(viewport).not.toHaveTextContent("Tìm thấy 5 độc giả");
    expect(viewport).not.toHaveTextContent("Email đang gõ dở");
  });

  it("clears stale error/warning toasts when a new success toast arrives and deduplicates visible copies", () => {
    render(<Toaster />);

    act(() => {
      pushToast({ variant: "error", message: "Ngày trả không hợp lệ" });
      pushToast({ variant: "warning", message: "Không có thay đổi" });
    });
    expect(screen.getByTestId("toastItem-error")).toBeInTheDocument();
    expect(screen.getByTestId("toastItem-warning")).toBeInTheDocument();

    act(() => {
      pushToast({ variant: "success", message: "Lưu phiếu trả thành công" });
      pushToast({ variant: "success", message: "Lưu phiếu trả thành công" });
    });

    expect(screen.queryByTestId("toastItem-error")).not.toBeInTheDocument();
    expect(screen.queryByTestId("toastItem-warning")).not.toBeInTheDocument();
    expect(screen.getAllByTestId("toastItem-success")).toHaveLength(1);
  });

  it("deduplicates identical emissions under React 19 StrictMode", () => {
    render(
      <StrictMode>
        <Toaster />
        <Alert id="lblThongBao" variant="success">
          Lưu phiếu mượn thành công
        </Alert>
      </StrictMode>
    );

    expect(screen.getAllByTestId("toastItem-success")).toHaveLength(1);
  });

  it("supports manual dismiss, auto-dismiss timeout, pause on hover, and 4-item stack cap", () => {
    vi.useFakeTimers();

    render(<Toaster />);

    let firstId: number | null = null;
    act(() => {
      firstId = pushToast({
        variant: "success",
        message: "Thông báo 1",
        durationMs: 3000,
      });
    });

    const firstToast = screen.getByTestId("toastItem-success");
    expect(firstToast).toHaveTextContent("Thông báo 1");

    // Hovering after 1.5s pauses countdown past 3s total.
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    fireEvent.mouseEnter(firstToast);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByTestId("toastItem-success")).toBeInTheDocument();

    // Leaving resumes remaining ~1.5s and auto-dismisses.
    fireEvent.mouseLeave(firstToast);
    act(() => {
      vi.advanceTimersByTime(1600);
    });
    expect(screen.queryByTestId("toastItem-success")).not.toBeInTheDocument();

    // Manual close button removes toast immediately.
    let secondId: number | null = null;
    act(() => {
      secondId = pushToast({
        variant: "warning",
        message: "Cảnh báo thủ công",
        durationMs: 10000,
      });
    });
    expect(secondId).not.toBe(firstId);
    fireEvent.click(screen.getByTestId(`butDongToast-${secondId}`));
    expect(screen.queryByTestId("toastItem-warning")).not.toBeInTheDocument();

    // Pushing 5 distinct toasts keeps only the 4 newest items.
    act(() => {
      for (let i = 1; i <= 5; i += 1) {
        pushToast({
          variant: "info",
          message: `Tin nhắn ${i}`,
          durationMs: 10000,
        });
      }
    });
    const visibleInfos = screen.getAllByTestId("toastItem-info");
    expect(visibleInfos).toHaveLength(4);
    expect(screen.getByTestId("toastViewport")).not.toHaveTextContent("Tin nhắn 1");
    expect(screen.getByTestId("toastViewport")).toHaveTextContent("Tin nhắn 5");
  });
});
