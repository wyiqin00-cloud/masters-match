import { describe, expect, it } from "vitest";
import {
  getData,
  isShellProgram,
  queryPrograms,
  resolveDeadlineStatus,
} from "../data";

describe("deadlineStatus derived from route requirement windows", () => {
  const pkuId = "ao.a56457fd3b40";

  it("marks PKU Guanghua as 已截止 once both windows have passed", () => {
    const raw = JSON.parse(
      JSON.stringify(getData().programById.get(pkuId))
    );
    raw.deadlineStatus = "当届有效";
    expect(resolveDeadlineStatus(raw, new Date("2026-12-24T12:00:00"))).toBe(
      "已截止"
    );
    expect(resolveDeadlineStatus(raw, new Date("2026-09-05T12:00:00"))).toBe(
      "当届有效"
    );
  });

  it("does not mark a program closed while another route window is still open", () => {
    const raw = JSON.parse(
      JSON.stringify(getData().programById.get(pkuId))
    );
    raw.deadlineStatus = "当届有效";
    raw.routeRequirements[1].lines = [
      "统考正式报名 2027-01-10 至 2027-01-20",
    ];
    expect(resolveDeadlineStatus(raw, new Date("2026-12-24T12:00:00"))).toBe(
      "当届有效"
    );
  });

  it("keeps 滚动招生 unchanged and exposes the corrected status in cached lists and maps", () => {
    const { programById, listItems } = getData();
    const pku = programById.get(pkuId);
    expect(pku?.deadlineStatus).toBe("已截止");
    expect(listItems.find((i) => i.id === pkuId)?.deadlineStatus).toBe("已截止");

    const raw = JSON.parse(JSON.stringify(pku));
    raw.deadlineStatus = "滚动招生";
    expect(resolveDeadlineStatus(raw, new Date("2026-12-24T12:00:00"))).toBe(
      "滚动招生"
    );
  });

  it("keeps conditional-early-close and future-close programs in openOnly results", () => {
    const ids = [
      "masters.eu-090bfbc46a81",
      "masters.reczz28lQgITsVY7",
    ];
    const { programById } = getData();
    for (const id of ids) {
      expect(programById.get(id)?.deadlineStatus).not.toBe("已截止");
    }
    const openIds = new Set(
      queryPrograms({ openOnly: true, limit: 5000 }).items.map((i) => i.id)
    );
    for (const id of ids) {
      expect(openIds.has(id)).toBe(true);
    }

    const explicitlyClosed = programById.get("phd.reczz28mcL14ADt4");
    expect(explicitlyClosed?.deadlineStatus).toBe("已截止");
    const allOpen = queryPrograms({ openOnly: true, limit: 5000 }).items;
    if (explicitlyClosed && !isShellProgram(explicitlyClosed)) {
      expect(allOpen.some((i) => i.id === explicitlyClosed.id)).toBe(false);
    }
  });
});
