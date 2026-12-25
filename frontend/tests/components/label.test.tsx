import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Label } from "@/components/ui/label";

describe("Label required indicator", () => {
  it("renders a red asterisk when required is true and omits it when false/unset", () => {
    const { rerender } = render(
      <div>
        <Label htmlFor="optField">Trường tùy chọn</Label>
        <input id="optField" />
        <Label htmlFor="reqField" required>
          Họ và tên
        </Label>
        <input id="reqField" />
      </div>
    );

    const optLabel = screen.getByText("Trường tùy chọn");
    expect(optLabel.querySelector("[data-required-mark]")).toBeNull();

    const reqLabel = screen.getByText("Họ và tên");
    const mark = reqLabel.querySelector("[data-required-mark]");
    expect(mark).not.toBeNull();
    expect(mark).toHaveTextContent("*");
    expect(mark).toHaveAttribute("aria-hidden", "true");
    expect(mark?.className).toContain("text-red-600");

    // Toggling required off removes the indicator cleanly.
    rerender(
      <div>
        <Label htmlFor="reqField" required={false}>
          Họ và tên
        </Label>
        <input id="reqField" />
      </div>
    );
    expect(
      screen.getByText("Họ và tên").querySelector("[data-required-mark]")
    ).toBeNull();
  });
});
