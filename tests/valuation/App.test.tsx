import { render, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import App from "../../src/dashboards/valuation/App";
import { NOW, sampleData } from "./fixtures";

describe("valuation dashboard", () => {
  it("shows a card for every market, with a zone only where there is enough history", () => {
    const { container } = render(<App data={sampleData({ uk: 12 })} now={NOW} />);
    const view = within(container);
    expect(view.getByText("大盤 ETF 現在貴不貴")).toBeInTheDocument();
    for (const name of ["美國", "已開發市場（不含美國）", "英國", "日本", "加拿大"]) {
      expect(view.getByRole("heading", { name })).toBeInTheDocument();
    }
    const usCard = view.getByRole("heading", { name: "美國" }).closest("article")!;
    expect(within(usCard).getByText("正常")).toBeInTheDocument();
    const ukCard = view.getByRole("heading", { name: "英國" }).closest("article")!;
    expect(within(ukCard).getByText("歷史不足")).toBeInTheDocument();
    expect(within(ukCard).getByText("1.20")).toBeInTheDocument();
  });

  it("lists every market side by side, cheapest P/E first, with the implied ROE", () => {
    const view = within(render(<App data={sampleData({ uk: 12 })} now={NOW} />).container);
    const rows = view.getAllByRole("row").slice(1, 6);
    expect(rows.map((row) => within(row).getAllByRole("cell")[0].textContent)).toEqual([
      "英國EWU",
      "日本EWJ",
      "已開發市場（不含美國）IDEV",
      "加拿大EWC",
      "美國IVV",
    ]);
    expect(within(rows[0]).getByText("10.0%")).toBeInTheDocument();
  });

  it("renders the committed data without throwing", () => {
    // Earlier renders stay in the document in this suite, so look only inside
    // this render's container.
    const view = within(render(<App now={NOW} />).container);
    expect(view.getAllByText(/持有 /)).toHaveLength(5);
  });
});
