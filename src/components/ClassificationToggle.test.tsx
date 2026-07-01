import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ClassificationToggle, type ToggleValue } from "./ClassificationToggle.tsx";

afterEach(cleanup);

describe("ClassificationToggle", () => {
  it("exposes a radiogroup with the checked option and text labels", () => {
    render(<ClassificationToggle value="external" onChange={() => {}} label="Classification for x" />);
    const group = screen.getByRole("radiogroup", { name: "Classification for x" });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "External" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Internal" })).toHaveAttribute("aria-checked", "false");
  });

  it("selects via click", async () => {
    const onChange = vi.fn();
    render(<ClassificationToggle value="unset" onChange={onChange} label="c" />);
    await userEvent.click(screen.getByRole("radio", { name: "Internal" }));
    expect(onChange).toHaveBeenCalledWith("internal");
  });

  it("moves selection with arrow keys (roving tabindex)", async () => {
    const values: ToggleValue[] = [];
    const onChange = (v: ToggleValue) => values.push(v);
    render(<ClassificationToggle value="internal" onChange={onChange} label="c" />);
    const checked = screen.getByRole("radio", { name: "Internal" });
    checked.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(values).toContain("external");
  });

  it("keeps only the checked option in the tab order", () => {
    render(<ClassificationToggle value="internal" onChange={() => {}} label="c" />);
    expect(screen.getByRole("radio", { name: "Internal" })).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("radio", { name: "External" })).toHaveAttribute("tabindex", "-1");
  });
});
