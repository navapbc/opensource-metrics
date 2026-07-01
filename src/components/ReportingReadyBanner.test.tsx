import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ReportingReadyBanner } from "./ReportingReadyBanner.tsx";

afterEach(cleanup);

describe("ReportingReadyBanner", () => {
  it("renders a non-dismissible alert when coverage is below the threshold", () => {
    render(<ReportingReadyBanner coverage={0.3} threshold={0.8} />);
    const banner = screen.getByRole("alert");
    expect(banner).toHaveTextContent(/70% unverified/);
    expect(banner).toHaveTextContent(/may be overstated/i);
    // No dismiss control — the caveat cannot be hidden.
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("renders nothing once coverage meets the threshold", () => {
    const { container } = render(<ReportingReadyBanner coverage={0.9} threshold={0.8} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing at exactly the threshold", () => {
    const { container } = render(<ReportingReadyBanner coverage={0.8} threshold={0.8} />);
    expect(container).toBeEmptyDOMElement();
  });
});
