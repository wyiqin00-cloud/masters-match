import { describe, expect, it, vi } from "vitest";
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

describe("deadlineStatus fallback for single-route admissions.deadlines (#146)", () => {
  const cloneProgram = (id: string) =>
    JSON.parse(JSON.stringify(getData().programById.get(id)));

  it("marks all 44 expired mainland exam records 已截止 and hides them from openOnly", () => {
    const { programs, listItems } = getData();
    const targets = programs.filter(
      (p) =>
        !p.routeRequirements?.length &&
        p.admissions.deadlines.includes("正式报名2026-10-15至10-24")
    );
    expect(targets).toHaveLength(44);
    expect(targets.map((p) => p.id)).toEqual(
      expect.arrayContaining(["ao.06bdece461cc", "ao.7b08c15069d8"])
    );
    for (const p of targets) {
      expect(p.deadlineStatus).toBe("已截止");
    }
    const targetIds = new Set(targets.map((p) => p.id));
    for (const item of listItems.filter((i) => targetIds.has(i.id))) {
      expect(item.deadlineStatus).toBe("已截止");
    }
    const openFull = queryPrograms({ openOnly: true, limit: 10000 }).items;
    const openShell = queryPrograms({
      openOnly: true,
      pool: "shell",
      limit: 10000,
    }).items;
    for (const item of [...openFull, ...openShell]) {
      expect(targetIds.has(item.id)).toBe(false);
    }
    const allFull = queryPrograms({ openOnly: false, limit: 10000 }).items;
    expect(allFull.filter((i) => targetIds.has(i.id))).toHaveLength(44);
  });

  it("resolves single-route window boundaries in UTC+8 and keeps future windows open", () => {
    for (const id of ["ao.06bdece461cc", "ao.7b08c15069d8"]) {
      const raw = cloneProgram(id);
      expect(raw.routeRequirements ?? []).toHaveLength(0);
      raw.deadlineStatus = "当届有效";
      expect(resolveDeadlineStatus(raw, new Date("2026-10-24T15:58:00Z"))).toBe(
        "当届有效"
      );
      expect(resolveDeadlineStatus(raw, new Date("2026-10-24T16:00:00Z"))).toBe(
        "已截止"
      );
    }

    const explicit = cloneProgram("ao.06bdece461cc");
    explicit.deadlineStatus = "当届有效";
    explicit.admissions.deadlines = "统考报名 2026-12-24 10:00 至 12-24 18:00";
    expect(resolveDeadlineStatus(explicit, new Date("2026-12-24T09:59:00Z"))).toBe(
      "当届有效"
    );
    expect(resolveDeadlineStatus(explicit, new Date("2026-12-24T10:00:00Z"))).toBe(
      "已截止"
    );

    explicit.admissions.deadlines = "正式报名 2027-01-05 至 2027-01-15";
    expect(resolveDeadlineStatus(explicit, new Date("2026-12-26T00:00:00Z"))).toBe(
      "当届有效"
    );
  });

  it("leaves records without a date interval and rolling/closed statuses unchanged", () => {
    const raw = cloneProgram("ao.06bdece461cc");
    raw.deadlineStatus = "开放/待核具体截点";
    raw.admissions.deadlines = "10月9日至12日预报名同样有效，后续安排待公布。";
    expect(resolveDeadlineStatus(raw, new Date("2026-12-26T00:00:00Z"))).toBe(
      "开放/待核具体截点"
    );
    raw.admissions.deadlines = "第一轮已结束，第二轮时间待定。";
    expect(resolveDeadlineStatus(raw, new Date("2026-12-26T00:00:00Z"))).toBe(
      "开放/待核具体截点"
    );

    raw.deadlineStatus = "滚动招生";
    raw.admissions.deadlines = "正式报名2026-10-15至10-24，已结束。";
    expect(resolveDeadlineStatus(raw, new Date("2026-12-26T00:00:00Z"))).toBe(
      "滚动招生"
    );
    raw.deadlineStatus = "已截止";
    raw.admissions.deadlines = "正式报名 2027-01-05 至 2027-01-15";
    expect(resolveDeadlineStatus(raw, new Date("2026-12-26T00:00:00Z"))).toBe(
      "已截止"
    );
  });

  it("does not close early when later windows or full dates remain", () => {
    const raw = cloneProgram("ao.06bdece461cc");
    raw.deadlineStatus = "当届有效";
    raw.routeRequirements = [];
    raw.admissions.deadlines =
      "优先轮 2026-10-01 至 2026-10-29；第二轮 2026-12-01 至 2027-01-15";
    expect(resolveDeadlineStatus(raw, new Date("2026-12-26T00:00:00Z"))).toBe(
      "当届有效"
    );

    const bocconi = getData().programById.get("masters.eu-a06cabf55758");
    expect(bocconi).toBeDefined();
    expect(bocconi?.routeRequirements ?? []).toHaveLength(0);
    expect(
      resolveDeadlineStatus(bocconi!, new Date("2026-12-26T04:00:00Z"))
    ).toBe("开放/待核具体截点");
  });

  it("produces identical results under process.env.TZ = UTC and Asia/Shanghai", () => {
    const raws = [
      cloneProgram("ao.06bdece461cc"),
      cloneProgram("ao.7b08c15069d8"),
    ];
    for (const raw of raws) raw.deadlineStatus = "当届有效";
    const instants = [
      "2026-10-24T15:58:00Z",
      "2026-10-24T16:00:00Z",
      "2026-12-24T12:00:00Z",
    ];
    const originalTz = process.env.TZ;
    try {
      process.env.TZ = "UTC";
      const utcResults = raws.map((raw) =>
        instants.map((iso) => resolveDeadlineStatus(raw, new Date(iso)))
      );
      process.env.TZ = "Asia/Shanghai";
      const cnResults = raws.map((raw) =>
        instants.map((iso) => resolveDeadlineStatus(raw, new Date(iso)))
      );
      expect(cnResults).toEqual(utcResults);
      for (const row of cnResults) {
        expect(row).toEqual(["当届有效", "已截止", "已截止"]);
      }
    } finally {
      if (originalTz === undefined) delete process.env.TZ;
      else process.env.TZ = originalTz;
    }
  });
});

it("applies the Hong Kong calendar boundary only to confirmed final deadlines", () => {
  const hk = getData().programs.filter(p => p.region === "香港");
  const city = hk.find(p => p.name === "MSc in FinTech and Digital Assets")!;
  const hku = hk.find(p => p.name === "Master of Finance")!;
  expect(resolveDeadlineStatus({ ...city, deadlineStatus: "滚动招生" }, new Date("2026-12-31T15:59:59Z"))).toBe("滚动招生");
  expect(resolveDeadlineStatus(city, new Date("2026-12-31T16:00:00Z"))).toBe("已截止");
  expect(resolveDeadlineStatus(hku, new Date("2027-02-27T00:00:00+08:00"))).toBe("待核");
  expect(hk.every(p => p.admissions.deadlines.includes("学制与申请见来源"))).toBe(true);
});

it("asks for HKU MFin round confirmation all day without inferring a noon cutoff", () => {
  vi.useFakeTimers();
  try {
    for (const [time, status, hint] of [
      ["02-25T23:59", "当届有效", "时区待核"],
      ["02-26T00:00", "待核", "请核对本轮截止时刻"],
      ["02-26T11:59", "待核", "请核对本轮截止时刻"],
      ["02-26T12:00", "待核", "请核对本轮截止时刻"],
      ["02-26T12:01", "待核", "请核对本轮截止时刻"],
      ["02-26T23:59", "待核", "请核对本轮截止时刻"],
      ["02-27T00:00", "待核", "请核对下一轮安排"],
    ]) {
      vi.setSystemTime(new Date(`2027-${time}:00+08:00`));
      const program = getData().programById.get("ao.acd97dfe51b1")!;
      expect(program.deadlineStatus).toBe(status);
      expect(program.admissions.deadlines).toContain(hint);
      expect(program.events[0]).toMatchObject({ time: "12:00", zone: "未核", label: expect.stringContaining("时区待核") });
    }
  } finally {
    vi.useRealTimers();
  }
});
