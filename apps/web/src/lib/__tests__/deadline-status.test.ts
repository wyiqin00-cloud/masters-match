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

  it("parses window end times explicitly as UTC+8 (China time) boundaries", () => {
    const raw = JSON.parse(
      JSON.stringify(getData().programById.get(pkuId))
    );
    raw.deadlineStatus = "当届有效";
    // Default end 23:59 China = 15:59 UTC
    raw.routeRequirements = [{ label: "统考", lines: ["统考报名 2026-12-24至12-24"] }];
    expect(resolveDeadlineStatus(raw, new Date("2026-12-24T15:58:00Z"))).toBe("当届有效");
    expect(resolveDeadlineStatus(raw, new Date("2026-12-24T16:00:00Z"))).toBe("已截止");

    // Explicit end hour 18:00 China = 10:00 UTC
    raw.routeRequirements = [
      { label: "统考", lines: ["统考报名 2026-12-24 10:00 至 12-24 18:00"] },
    ];
    expect(resolveDeadlineStatus(raw, new Date("2026-12-24T09:59:00Z"))).toBe("当届有效");
    expect(resolveDeadlineStatus(raw, new Date("2026-12-24T10:01:00Z"))).toBe("已截止");
  });

  it("produces identical results under process.env.TZ = UTC and Asia/Shanghai", () => {
    const raw = JSON.parse(
      JSON.stringify(getData().programById.get(pkuId))
    );
    raw.deadlineStatus = "当届有效";
    const instants = [
      "2026-09-08T01:59:00Z",
      "2026-09-08T02:01:00Z",
      "2026-10-24T15:58:00Z",
      "2026-10-24T16:00:00Z",
    ];
    const originalTz = process.env.TZ;
    try {
      process.env.TZ = "UTC";
      const utcResults = instants.map((iso) => resolveDeadlineStatus(raw, new Date(iso)));
      process.env.TZ = "Asia/Shanghai";
      const cnResults = instants.map((iso) => resolveDeadlineStatus(raw, new Date(iso)));
      expect(cnResults).toEqual(utcResults);
      expect(cnResults[0]).toBe("当届有效");
      expect(cnResults[1]).toBe("当届有效");
      expect(cnResults[2]).toBe("当届有效");
      expect(cnResults[3]).toBe("已截止");
    } finally {
      if (originalTz === undefined) delete process.env.TZ;
      else process.env.TZ = originalTz;
    }
  });
});
