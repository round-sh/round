import { describe, expect, it } from "vitest";

import type { OutreachContextManifest } from "@/lib/crm/outreach-context";

import { buildContextChips, kindLabel, kindObjectives, shortDate } from "./outreach-shared";

describe("kindLabel", () => {
  it("maps known kinds to their human labels", () => {
    expect(kindLabel("intro-request")).toBe("Intro request");
    expect(kindLabel("forwardable-blurb")).toBe("Forwardable blurb");
    expect(kindLabel("cold-email")).toBe("Cold email");
    expect(kindLabel("follow-up")).toBe("Follow-up");
    expect(kindLabel("investor-update")).toBe("Investor update");
  });

  it("falls back to Outreach for unknown / null kinds", () => {
    expect(kindLabel(null)).toBe("Outreach");
    expect(kindLabel("something-else")).toBe("Outreach");
  });
});

describe("kindObjectives", () => {
  it("returns the follow-up brief", () => {
    expect(kindObjectives("follow-up")).toEqual([
      "Recall the last conversation",
      "Lead with what's new",
      "One clear next step",
    ]);
  });

  it("shares one brief for intro-request and cold-email", () => {
    const intro = kindObjectives("intro-request");
    expect(intro).toEqual([
      "Lead with why this investor",
      "One sharp traction point",
      "One low-friction ask",
    ]);
    expect(kindObjectives("cold-email")).toEqual(intro);
  });

  it("falls back to the generic brief", () => {
    expect(kindObjectives(null)).toEqual(["Specific to this investor", "One clear ask"]);
  });
});

describe("shortDate", () => {
  it("is null-safe and rejects invalid dates", () => {
    expect(shortDate(null)).toBeNull();
    expect(shortDate("not-a-date")).toBeNull();
  });

  it("formats a valid ISO date", () => {
    // Locale-independent assertion: just that it produces a non-empty string.
    expect(shortDate("2026-06-14T00:00:00.000Z")).toMatch(/\w/);
  });
});

function manifest(over: Partial<OutreachContextManifest> = {}): OutreachContextManifest {
  return {
    signals: { count: 0, latest: null, stale: false },
    meetings: { count: 0, latest: null },
    objections: { count: 0 },
    companyDocs: { present: false, files: [] },
    round: { name: null },
    recipient: null,
    gaps: [],
    ...over,
  };
}

describe("buildContextChips", () => {
  it("renders empty-state chips when nothing is present", () => {
    const chips = buildContextChips(manifest());
    expect(chips.map((c) => c.label)).toEqual(["No signals", "No meetings", "No company docs"]);
    expect(chips.every((c) => c.tone === undefined)).toBe(true);
  });

  it("orders recipient → signals → meetings → objections → docs → round and counts/pluralizes", () => {
    const chips = buildContextChips(
      manifest({
        recipient: { name: "Ada", role: "Partner" },
        signals: { count: 1, latest: "2026-06-14T00:00:00.000Z", stale: false },
        meetings: { count: 2, latest: "2026-06-10T00:00:00.000Z" },
        objections: { count: 3 },
        companyDocs: { present: true, files: ["deck.pdf", "metrics.csv"] },
        round: { name: "Seed" },
      }),
    );
    const labels = chips.map((c) => c.label);
    expect(labels[0]).toBe("To: Ada");
    expect(labels[1]).toMatch(/^1 signal · /);
    expect(labels[2]).toMatch(/^2 meetings · /);
    expect(labels[3]).toBe("3 objections");
    expect(labels[4]).toBe("2 company docs");
    expect(labels[5]).toBe("Seed");
  });

  it("flags the signals chip as stale", () => {
    const chips = buildContextChips(
      manifest({ signals: { count: 4, latest: null, stale: true } }),
    );
    const signalsChip = chips.find((c) => c.label.startsWith("4 signal"));
    expect(signalsChip?.tone).toBe("stale");
    expect(signalsChip?.label).toBe("4 signals");
  });

  it("omits objections, recipient and round when absent", () => {
    const labels = buildContextChips(manifest()).map((c) => c.label);
    expect(labels.some((l) => l.startsWith("To:"))).toBe(false);
    expect(labels.some((l) => l.includes("objection"))).toBe(false);
  });
});
