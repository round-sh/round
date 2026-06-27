import { describe, expect, it } from "vitest";

import { buildGroups, deriveBoard, laneScent } from "./group-tasks";
import type { TaskTicket } from "./types";

function task(p: Partial<TaskTicket> & { id: number }): TaskTicket {
  return {
    id: p.id,
    text: p.text ?? `task ${p.id}`,
    notes: null,
    bucket: p.bucket ?? "today",
    dueAt: p.dueAt ?? null,
    dueLabel: p.dueLabel ?? null,
    status: p.status ?? "open",
    pinned: p.pinned ?? false,
    investorId: p.investorId ?? null,
    investorName: p.investorName ?? null,
    logoSrc: null,
    stageLabel: p.stageLabel ?? null,
    stageStyle: null,
    impactLabel: p.impactLabel ?? null,
    impactScore: p.impactScore ?? 0,
    meeting: null,
    createdAt: null,
  };
}

describe("buildGroups", () => {
  it("groups by due bucket in lane order, dropping empty lanes", () => {
    const items = [
      task({ id: 1, bucket: "today" }),
      task({ id: 2, bucket: "overdue" }),
      task({ id: 3, bucket: "today" }),
    ];
    const groups = buildGroups(items, "due");
    expect(groups.map((g) => g.key)).toEqual(["overdue", "today"]);
    expect(groups[0].rows.map((r) => r.id)).toEqual([2]);
    expect(groups[1].rows.map((r) => r.id)).toEqual([1, 3]);
    expect(groups.every((g) => g.defaultOpen)).toBe(true);
  });

  it("groups by investor, sorting by max impact and pushing no-investor last", () => {
    const items = [
      task({ id: 1, investorName: "Acme", impactScore: 5 }),
      task({ id: 2, investorName: null, impactScore: 99 }),
      task({ id: 3, investorName: "Beta", impactScore: 9 }),
      task({ id: 4, investorName: "Acme", impactScore: 2 }),
    ];
    const groups = buildGroups(items, "investor");
    expect(groups.map((g) => g.label)).toEqual(["Beta", "Acme", "No investor"]);
    expect(groups[1].rows.map((r) => r.id)).toEqual([1, 4]);
  });

  it("groups by stage in ladder order with none last", () => {
    const items = [
      task({ id: 1, stageLabel: "Committed" }),
      task({ id: 2, stageLabel: null }),
      task({ id: 3, stageLabel: "Lead" }),
    ];
    const groups = buildGroups(items, "stage");
    const labels = groups.map((g) => g.label);
    expect(labels[labels.length - 1]).toBe("No investor");
    // Lead is earlier in the ladder than Committed.
    expect(labels.indexOf("Lead")).toBeLessThan(labels.indexOf("Committed"));
  });
});

describe("laneScent", () => {
  it("returns the shared impact label for investor groups", () => {
    const g = { key: "Acme", label: "Acme", defaultOpen: true, rows: [task({ id: 1, impactLabel: "$2M" })] };
    expect(laneScent("investor", g)).toBe("$2M");
  });

  it("counts distinct investors for stage groups", () => {
    const g = {
      key: "Lead",
      label: "Lead",
      defaultOpen: true,
      rows: [
        task({ id: 1, investorName: "Acme" }),
        task({ id: 2, investorName: "Acme" }),
        task({ id: 3, investorName: "Beta" }),
      ],
    };
    expect(laneScent("stage", g)).toBe("2 investors");
  });

  it("counts round-moving tasks for the overdue due lane", () => {
    const g = {
      key: "overdue",
      label: "Overdue",
      defaultOpen: true,
      rows: [task({ id: 1, stageLabel: "Diligence" }), task({ id: 2, stageLabel: null })],
    };
    expect(laneScent("due", g)).toBe("1 move the round");
  });

  it("is undefined for a non-overdue due lane", () => {
    const g = { key: "today", label: "Today", defaultOpen: true, rows: [task({ id: 1 })] };
    expect(laneScent("due", g)).toBeUndefined();
  });
});

describe("deriveBoard", () => {
  const items = [
    task({ id: 1, status: "open", bucket: "overdue" }),
    task({ id: 2, status: "open", bucket: "today" }),
    task({ id: 3, status: "done" }),
  ];

  it("splits open/done and spotlights the first open task as hero in due mode", () => {
    const d = deriveBoard(items, "due");
    expect(d.openItems.map((t) => t.id)).toEqual([1, 2]);
    expect(d.doneItems.map((t) => t.id)).toEqual([3]);
    expect(d.hero?.id).toBe(1);
    // Hero is sliced out of the lanes.
    expect(d.laneItems.map((t) => t.id)).toEqual([2]);
    expect(d.flatIds).toEqual([2]);
  });

  it("has no hero in investor/stage modes and keeps all open items in lanes", () => {
    const d = deriveBoard(items, "investor");
    expect(d.hero).toBeNull();
    expect(d.laneItems.map((t) => t.id)).toEqual([1, 2]);
    expect(d.flatIds.sort()).toEqual([1, 2]);
  });
});
