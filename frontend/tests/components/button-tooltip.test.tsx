import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Button } from "@/components/ui/button";

describe("Button disabled hover tooltip", () => {
  it("renders portal tooltip with exact reason on hover, dismisses on leave/Escape/scroll, and keeps native disabled button", () => {
    const reason =
      "Không thể hủy vì độc giả đã mượn sách vào ngày 30/12/2026 (sau ngày hết hạn cũ 15/12/2026).";

    render(
      <Button data-testid="btn-cancel" disabled title={reason}>
        Hủy
      </Button>
    );

    const button = screen.getByTestId("btn-cancel");
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("title", reason);

    const wrapper = button.parentElement;
    expect(wrapper).toHaveAttribute("data-disabled-tooltip-wrapper", "true");
    expect(wrapper?.className).toContain("cursor-not-allowed");
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    // Hovering the wrapper immediately renders the portal tooltip in document.body.
    fireEvent.mouseEnter(wrapper!);
    const tooltip = screen.getByRole("tooltip");
    expect(tooltip).toHaveTextContent(reason);
    expect(tooltip.parentElement).toBe(document.body);
    expect(button).toHaveAttribute("aria-describedby", tooltip.id);

    // Leaving dismisses the tooltip.
    fireEvent.mouseLeave(wrapper!);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    // Escape dismisses an open tooltip.
    fireEvent.mouseEnter(wrapper!);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    // Scroll dismisses an open tooltip so scrolled tables never leave stale popovers.
    fireEvent.mouseEnter(wrapper!);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    fireEvent.scroll(window);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("does not mount wrapper when enabled or when disabled without title, and resets state across enable/disable transitions", () => {
    const { rerender } = render(
      <Button data-testid="btn-dynamic" disabled title="Chưa chọn độc giả">
        Gia hạn
      </Button>
    );

    const disabledBtn = screen.getByTestId("btn-dynamic");
    fireEvent.mouseEnter(disabledBtn.parentElement!);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Chưa chọn độc giả");

    // Re-enabling immediately removes wrapper & tooltip.
    rerender(
      <Button data-testid="btn-dynamic" disabled={false} title="Chưa chọn độc giả">
        Gia hạn
      </Button>
    );
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    expect(
      screen.getByTestId("btn-dynamic").parentElement
    ).not.toHaveAttribute("data-disabled-tooltip-wrapper");

    // Re-disabling starts closed (no stale open tooltip).
    rerender(
      <Button data-testid="btn-dynamic" disabled title="Chưa chọn độc giả">
        Gia hạn
      </Button>
    );
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    // Disabled without title also avoids unnecessary wrapper.
    rerender(
      <Button data-testid="btn-dynamic" disabled>
        Gia hạn
      </Button>
    );
    expect(
      screen.getByTestId("btn-dynamic").parentElement
    ).not.toHaveAttribute("data-disabled-tooltip-wrapper");
  });

  it("forwards w-full and shrink-0 layout classes to the disabled tooltip wrapper", () => {
    render(
      <Button
        data-testid="btn-full"
        className="w-full shrink-0"
        disabled
        title="Lý do khóa"
      >
        Lưu
      </Button>
    );

    const wrapper = screen.getByTestId("btn-full").parentElement;
    expect(wrapper?.className).toContain("w-full");
    expect(wrapper?.className).toContain("shrink-0");
  });
});
