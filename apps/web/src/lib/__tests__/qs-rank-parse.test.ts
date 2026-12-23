import { describe, expect, it } from "vitest";
import { parseQsRank } from "../agent/sandbox-shared";

describe("parseQsRank keeps rank meaning", () => {
  it("treats 未入前50 as a non-rank instead of QS 50", () => {
    expect(parseQsRank("未入前50")).toEqual({ num: null, label: "QS 未入前50" });
  });

  it("accepts a real exact rank and preserves tied/range wording", () => {
    expect(parseQsRank("50")).toEqual({ num: 50, label: "QS 50" });
    expect(parseQsRank("49")).toEqual({ num: 49, label: "QS 49" });
    expect(parseQsRank("并列68")).toEqual({ num: 68, label: "QS 并列68" });
    expect(parseQsRank("=16")).toEqual({ num: 16, label: "QS =16" });
    expect(parseQsRank("51-100")).toEqual({ num: 100, label: "QS 51-100" });
  });

  it("separates unknown and compound rankings from exact numbers", () => {
    expect(parseQsRank("待核")).toEqual({ num: null, label: "QS 待核" });
    expect(parseQsRank("待核：尚未逐项确认")).toEqual({
      num: null,
      label: "QS 待核",
    });
    expect(parseQsRank("ETH并列8；UZH并列98（联合项目）")).toEqual({
      num: null,
      label: "QS ETH并列8；UZH并列98（联合项目）",
    });
  });
});
