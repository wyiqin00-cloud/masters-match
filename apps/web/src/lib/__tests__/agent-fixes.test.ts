import { expect, it } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "../../app/api/agent/turn/route";
import { evaluateSandbox, DEFAULT_SANDBOX_STATE } from "../agent/sandbox";
import { getData } from "../data";

it("skips locally without inferring other fields from the text", async () => {
  const res = await POST(new NextRequest("http://localhost/api/agent/turn", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ state: { slots: {}, askedIds: [], skipped: [], stage: "core" },
      action: "skip_slot", lastAskedSlot: "grade", lastUserMessage: "我大三", turnCount: 1 }),
  }));
  expect(await res.json()).toMatchObject({ fallback_reason: "skip_local", skipped_slots: ["grade"], updated_slots: {} });
});

it("grounds citations in the actual catalogue and never pads an empty pool", () => {
  const pool = evaluateSandbox(DEFAULT_SANDBOX_STATE);
  expect(pool.citedPrograms?.length).toBeGreaterThan(0);
  for (const c of pool.citedPrograms ?? []) expect(getData().programById.get(c.id)?.name).toBe(c.name);
  expect(evaluateSandbox({ ...DEFAULT_SANDBOX_STATE, discipline: "不存在" }).citedPrograms).toEqual([]);
});
