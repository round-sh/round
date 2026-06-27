import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * Apply-logic safety net for the proposal engine — the riskiest path in the app
 * (a bad apply silently corrupts the CRM / cap table). We point the workspace at
 * a fresh temp dir so the db Proxy opens + migrates an isolated round.db, then
 * drive the real handlers through `dispatch` (validate + mutate) and the queue
 * (dedupe + idempotency). All imports are static; the db Proxy resolves the
 * workspace lazily on first access, after `beforeAll` sets ROUND_WORKSPACE.
 */

import { db } from "../../../db";
import {
  agentActions,
  communications,
  contacts,
  investors,
  meetings,
  objections,
  outreachDrafts,
  scenarios,
  tasks,
  xTrackedAuthors,
} from "../../../db/schema";
import { baseScenario } from "../../round/fixtures";
import { activeScenario } from "../../round/raise";
import { serializeScenario } from "../../round/serialize";
import { createProposal, applyProposal, listPendingProposals } from "./queue";
import { dispatch } from "./registry";
import { buildProposalView, payloadInvestorId, payloadRoundId, payloadTaskId } from "./view";

const past = "2020-01-02";
const future = "2999-01-02";

beforeAll(() => {
  process.env.ROUND_WORKSPACE = mkdtempSync(join(tmpdir(), "round-proposals-"));
});

beforeEach(() => {
  // Fresh slate per test (order respects FKs loosely; sqlite FKs are deferred here).
  for (const t of [
    agentActions,
    communications,
    meetings,
    objections,
    outreachDrafts,
    tasks,
    contacts,
    xTrackedAuthors,
    scenarios,
    investors,
  ]) {
    db.delete(t).run();
  }
});

function seedScenario() {
  db.insert(scenarios)
    .values({ name: "Base", isDefault: true, data: serializeScenario(baseScenario) })
    .run();
}

describe("dispatch — apply mutations", () => {
  it("investors.add inserts a row", () => {
    const result = dispatch("investors.add", { investor: { name: "Acme Ventures", tier: "A" } });
    expect(result).toMatch(/Added investor #\d+ \(Acme Ventures\)/);
    const rows = db.select().from(investors).all();
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe("Acme Ventures");
  });

  it("investors.add with a past intro communication logs it and bumps lastContactAt", () => {
    dispatch("investors.add", {
      investor: { name: "Zed Angels" },
      introCommunication: { direction: "inbound", subject: "Intro", date: past, source: "matcap" },
    });
    const inv = db.select().from(investors).get()!;
    const comms = db.select().from(communications).all();
    expect(comms).toHaveLength(1);
    expect(comms[0].investorId).toBe(inv.id);
    expect(inv.lastContactAt).toBe(past); // past-dated touch advances the shortcut
  });

  it("investors.update with acceptedFields applies only the accepted subset", () => {
    const [inv] = db.insert(investors).values({ name: "Acme", status: "Researching" }).returning().all();
    dispatch(
      "investors.update",
      { id: inv.id, patch: { status: "Meeting set", nextAction: "Send deck" } },
      { overrides: { acceptedFields: ["status"] } },
    );
    const after = db.select().from(investors).where(eq(investors.id, inv.id)).get()!;
    expect(after.status).toBe("Meeting set");
    expect(after.nextAction).toBeNull(); // nextAction was not accepted
  });

  it("meeting.create bumps lastContactAt for a past meeting but not a future one", () => {
    const [inv] = db.insert(investors).values({ name: "Acme" }).returning().all();
    dispatch("meeting.create", { meeting: { investorId: inv.id, date: past, title: "First call" } });
    expect(db.select().from(investors).where(eq(investors.id, inv.id)).get()!.lastContactAt).toBe(past);

    const [inv2] = db.insert(investors).values({ name: "Beta" }).returning().all();
    dispatch("meeting.create", { meeting: { investorId: inv2.id, date: future } });
    expect(db.select().from(investors).where(eq(investors.id, inv2.id)).get()!.lastContactAt).toBeNull();
  });

  it("contacts.add keeps at most one primary per org", () => {
    const [inv] = db.insert(investors).values({ name: "Acme" }).returning().all();
    dispatch("contacts.add", { contact: { investorId: inv.id, name: "Aaron", primary: true } });
    dispatch("contacts.add", { contact: { investorId: inv.id, name: "Bea", primary: true } });
    const primaries = db.select().from(contacts).all().filter((c) => c.primary);
    expect(primaries).toHaveLength(1);
    expect(primaries[0].name).toBe("Bea");
  });

  it("spend.add appends a line to the active scenario", () => {
    seedScenario();
    const before = activeScenario(db.select().from(scenarios).all())!.spend.length;
    dispatch("spend.add", {
      item: { label: "Senior eng", category: "Headcount", kind: "headcount", count: 1, salaryEach: 180000, startMonth: 3 },
    });
    const after = activeScenario(db.select().from(scenarios).all())!.spend;
    expect(after).toHaveLength(before + 1);
    expect(after.at(-1)!.label).toBe("Senior eng");
  });
});

describe("dispatch — validation gate", () => {
  it("rejects an investors.add without a name", () => {
    expect(() => dispatch("investors.add", { investor: {} })).toThrow();
    expect(db.select().from(investors).all()).toHaveLength(0);
  });

  it("rejects a tasks.add without text", () => {
    expect(() => dispatch("tasks.add", { task: {} })).toThrow();
  });

  it("rejects a round.checkStatus with an unknown status", () => {
    expect(() => dispatch("round.checkStatus", { roundId: 1, investmentId: 1, status: "nope" })).toThrow();
  });

  it("throws on an unknown kind", () => {
    expect(() => dispatch("bogus.kind", {})).toThrow(/Unknown proposal kind/);
  });
});

describe("queue — dedupe & idempotency", () => {
  it("collapses a re-synced meeting.create by (source, externalId)", () => {
    const payload = { meeting: { source: "granola", externalId: "g-123", title: "Sync" } };
    const a = createProposal({ kind: "meeting.create", summary: "m", payload });
    const b = createProposal({ kind: "meeting.create", summary: "m", payload });
    expect(b).toBe(a);
    expect(db.select().from(agentActions).all()).toHaveLength(1);
  });

  it("collapses an identical files.patch by path + content", () => {
    const payload = { path: "company/profile.md", baseContent: "", proposedContent: "hi" };
    const a = createProposal({ kind: "files.patch", summary: "f", payload });
    const b = createProposal({ kind: "files.patch", summary: "f", payload });
    expect(b).toBe(a);
  });

  it("skips an engage.track-author already tracked live (sentinel -1)", () => {
    db.insert(xTrackedAuthors).values({ handle: "naval" }).run();
    const id = createProposal({
      kind: "engage.track-author",
      summary: "t",
      payload: { author: { handle: "naval" } },
    });
    expect(id).toBe(-1);
    expect(db.select().from(agentActions).all()).toHaveLength(0);
  });

  it("applyProposal is idempotent — applying twice mutates once", async () => {
    const id = createProposal({
      kind: "investors.add",
      summary: "add",
      payload: { investor: { name: "Once Capital" } },
    });
    await applyProposal(id);
    await applyProposal(id);
    expect(db.select().from(investors).all()).toHaveLength(1);
    expect(db.select().from(agentActions).where(eq(agentActions.id, id)).get()!.status).toBe("applied");
  });
});

describe("resilience to malformed payloads", () => {
  // The view/targeting hooks run on raw, unvalidated rows and are mapped over
  // every pending proposal with no per-row try/catch — a single bad row must
  // degrade gracefully, never throw and blank the whole approvals/pipeline page.
  const malformed: [string, Record<string, unknown>][] = [
    ["investors.update", { wrong: 1 }],
    ["meeting.create", { wrong: 1 }],
    ["email.log", { wrong: 1 }],
    ["tasks.add", { wrong: 1 }],
    ["tasks.update", { wrong: 1 }],
    ["contacts.add", { wrong: 1 }],
    ["objections.add", { wrong: 1 }],
    ["outreach.draft", { wrong: 1 }],
    ["engage.track-author", { wrong: 1 }],
    ["round.terms", { wrong: 1 }],
    ["spend.add", { wrong: 1 }],
  ];

  it("targeting helpers return null instead of throwing on a bad payload", () => {
    for (const [kind, payload] of malformed) {
      expect(() => payloadInvestorId(kind, payload), kind).not.toThrow();
      expect(() => payloadTaskId(kind, payload), kind).not.toThrow();
      expect(() => payloadRoundId(kind, payload), kind).not.toThrow();
      expect(payloadInvestorId(kind, payload)).toBeNull();
    }
  });

  it("buildProposalView renders a bad pending row without throwing", () => {
    for (const [kind, payload] of malformed) {
      db.insert(agentActions).values({ kind, summary: "x", payload: JSON.stringify(payload) }).run();
    }
    const rows = listPendingProposals();
    expect(rows.length).toBe(malformed.length);
    for (const row of rows) {
      expect(() => buildProposalView(row), row.kind).not.toThrow();
      expect(buildProposalView(row).kindLabel).toBeTruthy();
    }
  });

  it("createProposal tolerates a payload missing its wrapper (dedupe no-throws)", () => {
    expect(() =>
      createProposal({ kind: "meeting.create", summary: "x", payload: { wrong: 1 } }),
    ).not.toThrow();
    expect(db.select().from(agentActions).all()).toHaveLength(1);
  });
});
