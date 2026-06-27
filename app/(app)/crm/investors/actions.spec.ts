import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// revalidatePath throws outside a request context — stub it (hoisted by vitest).
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

import { db } from "@/db";
import { investors } from "@/db/schema";
import { eq } from "drizzle-orm";

import { initTestWorkspace, clearTables } from "@/test/support/workspace";
import {
  createInvestor,
  importInvestors,
  setInvestorStarred,
  refreshInvestorSignals,
  generateTalkingPointsAction,
  researchFundAction,
  researchPeopleAction,
} from "./actions";

/**
 * Characterization tests: lock in the CURRENT behavior of the non-AI / non-Exa
 * mutations on the investors-table surface (createInvestor, importInvestors,
 * setInvestorStarred). AI/Exa-keyed paths are asserted only for their no-key
 * early-return shape — no network calls.
 */

beforeAll(() => {
  initTestWorkspace();
  // Ensure the no-key early-returns are exercised as such (and never hit the net).
  delete process.env.EXA_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
});

beforeEach(() => {
  clearTables(db, [investors]);
});

describe("createInvestor", () => {
  it("inserts a row and returns ok + the new id", async () => {
    const res = await createInvestor({ name: "  Acme Ventures  " });
    expect(res.ok).toBe(true);
    expect(typeof res.id).toBe("number");

    const row = db.select().from(investors).where(eq(investors.id, res.id!)).get();
    expect(row).toBeTruthy();
    // Name is trimmed before insert.
    expect(row!.name).toBe("Acme Ventures");
    // Unspecified optionals land as null.
    expect(row!.website).toBeNull();
    expect(row!.linkedin).toBeNull();
    expect(row!.xHandle).toBeNull();
    expect(row!.tier).toBeNull();
    expect(row!.checkSize).toBeNull();
  });

  it("persists valid website / linkedin / xHandle / tier / checkSize", async () => {
    const res = await createInvestor({
      name: "Bedrock",
      website: "https://bedrock.com",
      linkedin: "https://linkedin.com/company/bedrock",
      xHandle: "@bedrock",
      tier: "A",
      checkSize: "  $1-3M  ",
      type: "Fund",
    });
    expect(res.ok).toBe(true);

    const row = db.select().from(investors).where(eq(investors.id, res.id!)).get();
    expect(row!.website).toBe("https://bedrock.com");
    expect(row!.linkedin).toBe("https://linkedin.com/company/bedrock");
    // xHandle is normalized — stored without the leading "@".
    expect(row!.xHandle).toBe("bedrock");
    expect(row!.tier).toBe("A");
    // checkSize is trimmed.
    expect(row!.checkSize).toBe("$1-3M");
  });

  it("rejects an empty name without inserting", async () => {
    const res = await createInvestor({ name: "   " });
    expect(res).toEqual({ ok: false, error: "Name is required." });
    expect(db.select().from(investors).all()).toHaveLength(0);
  });

  it("rejects an invalid tier", async () => {
    const res = await createInvestor({ name: "X", tier: "Z" });
    expect(res).toEqual({ ok: false, error: "Tier must be A, B, or C." });
    expect(db.select().from(investors).all()).toHaveLength(0);
  });

  it("rejects a non-http website", async () => {
    const res = await createInvestor({ name: "X", website: "ftp://nope.com" });
    expect(res).toEqual({ ok: false, error: "Website must be an http(s) URL." });
    expect(db.select().from(investors).all()).toHaveLength(0);
  });

  it("rejects a non-http linkedin", async () => {
    const res = await createInvestor({ name: "X", linkedin: "linkedin.com/in/x" });
    expect(res).toEqual({ ok: false, error: "LinkedIn must be an http(s) URL." });
    expect(db.select().from(investors).all()).toHaveLength(0);
  });

  it("rejects an unparseable x handle", async () => {
    const res = await createInvestor({ name: "X", xHandle: "not a handle!!" });
    expect(res).toEqual({
      ok: false,
      error: "X must be a handle (@acme) or an x.com profile URL.",
    });
    expect(db.select().from(investors).all()).toHaveLength(0);
  });
});

describe("importInvestors", () => {
  it("returns the no-rows shape for empty input without inserting", async () => {
    const res = await importInvestors("   \n  ");
    expect(res.ok).toBe(false);
    expect(res.count).toBe(0);
    expect(res.error).toBe("No investors found to import.");
    expect(db.select().from(investors).all()).toHaveLength(0);
  });

  it("bulk-inserts a bare name-per-line list", async () => {
    const res = await importInvestors("Alpha Capital\nBeta Partners\nGamma Fund");
    expect(res.ok).toBe(true);
    expect(res.count).toBe(3);
    expect(res.errors).toEqual([]);

    const rows = db.select().from(investors).all();
    expect(rows).toHaveLength(3);
    const names = rows.map((r) => r.name).sort();
    expect(names).toEqual(["Alpha Capital", "Beta Partners", "Gamma Fund"]);
  });

  it("bulk-inserts a CSV with header, mapping fields and dropping invalid urls", async () => {
    const csv = [
      "name,tier,hq,stage,check size,website,linkedin,x,fit,notes",
      "Founders Fund,A,SF,Seed,$1-5M,https://foundersfund.com,not-a-url,@ff,9,top target",
      "Sketchy Cap,Z,,,, , , ,,",
    ].join("\n");
    const res = await importInvestors(csv);
    expect(res.ok).toBe(true);
    expect(res.count).toBe(2);

    const ff = db.select().from(investors).where(eq(investors.name, "Founders Fund")).get();
    expect(ff).toBeTruthy();
    expect(ff!.tier).toBe("A");
    expect(ff!.hq).toBe("SF");
    expect(ff!.stage).toBe("Seed");
    expect(ff!.checkSize).toBe("$1-5M");
    expect(ff!.website).toBe("https://foundersfund.com");
    // Invalid linkedin url dropped to null (per-row, doesn't fail the batch).
    expect(ff!.linkedin).toBeNull();
    expect(ff!.xHandle).toBe("ff");
    expect(ff!.fit).toBe(9);
    expect(ff!.notes).toBe("top target");

    // An invalid tier ("Z") is normalized to null rather than rejecting the row.
    const sk = db.select().from(investors).where(eq(investors.name, "Sketchy Cap")).get();
    expect(sk).toBeTruthy();
    expect(sk!.tier).toBeNull();
  });
});

describe("setInvestorStarred", () => {
  it("sets the starred flag and bumps updatedAt", async () => {
    const [created] = db
      .insert(investors)
      .values({ name: "Sequoia", updatedAt: "2020-01-01T00:00:00.000Z" })
      .returning({ id: investors.id })
      .all();

    const res = await setInvestorStarred(created.id, true);
    expect(res).toEqual({ ok: true });

    const row = db.select().from(investors).where(eq(investors.id, created.id)).get();
    expect(row!.starred).toBe(true);
    expect(row!.updatedAt).not.toBe("2020-01-01T00:00:00.000Z");
  });

  it("toggles back off", async () => {
    const [created] = db
      .insert(investors)
      .values({ name: "a16z", starred: true })
      .returning({ id: investors.id })
      .all();

    const res = await setInvestorStarred(created.id, false);
    expect(res).toEqual({ ok: true });

    const row = db.select().from(investors).where(eq(investors.id, created.id)).get();
    expect(row!.starred).toBe(false);
  });

  it("returns a not-found error for a missing id", async () => {
    const res = await setInvestorStarred(99999, true);
    expect(res).toEqual({ ok: false, error: "Investor #99999 not found." });
  });
});

describe("AI / Exa actions without keys (no-key early-return shape)", () => {
  it("refreshInvestorSignals returns the missing-EXA-key error", async () => {
    const res = await refreshInvestorSignals(1);
    expect(res.ok).toBe(false);
    expect(res.error).toContain("EXA_API_KEY is not set");
  });

  it("generateTalkingPointsAction returns the missing-ANTHROPIC-key error", async () => {
    const res = await generateTalkingPointsAction(1);
    expect(res.ok).toBe(false);
    expect(res.error).toContain("ANTHROPIC_API_KEY is not set");
  });

  it("researchFundAction returns the missing-EXA-key error", async () => {
    const res = await researchFundAction(1);
    expect(res.ok).toBe(false);
    expect(res.error).toContain("EXA_API_KEY is not set");
  });

  it("researchPeopleAction returns the missing-EXA-key error", async () => {
    const res = await researchPeopleAction(1);
    expect(res.ok).toBe(false);
    expect(res.error).toContain("EXA_API_KEY is not set");
  });
});
