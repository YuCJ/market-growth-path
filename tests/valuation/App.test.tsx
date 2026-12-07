import { render, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import App from "../../src/dashboards/valuation/App";
import { NOW, sampleData } from "./fixtures";

describe("valuation dashboard", () => {
  it("shows a card with a zone for every market", () => {
    const { container } = render(<App data={sampleData({ uk: 12 })} now={NOW} />);
    const view = within(container);
    expect(view.getByText("大盤 ETF 現在貴不貴")).toBeInTheDocument();
    for (const name of ["美國", "已開發市場（不含美國）", "英國", "日本", "加拿大"]) {
      expect(view.getByRole("heading", { name })).toBeInTheDocument();
    }
    expect(view.getAllByText("便宜").length).toBeGreaterThan(0);
  });

  it("renders the committed data without throwing", () => {
    // Earlier renders stay in the document in this suite, so look only inside
    // this render's container.
    const view = within(render(<App now={NOW} />).container);
    expect(view.getAllByText(/持有 /)).toHaveLength(5);
  });
});
