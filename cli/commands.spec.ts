import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { db } from "@/db";
import { agentActions, investors, scenarios, tasks } from "@/db/schema";
import { clearTables, initTestWorkspace } from "@/test/support/workspace";

import { runCommand } from "./commands";

/**
 * Characterization net for the `round` CLI dispatch — locks in the current
 * behavior of runCommand (exit codes, proposal/DB writes, key output lines)
 * before the command file is split into a registry, so the refactor is provably
 * behavior-preserving. Read commands print + return 0; write commands propose
 * (or apply with --yes); missing-key syncs and bad args return 1.
 */

beforeAll(() => initTestWorkspace());

let out: string[];
let err: string[];

beforeEach(() => {
  clearTables(db, [agentActions, tasks, investors, scenarios]);
  out = [];
  err = [];
  vi.spyOn(process.stdout, "write").mockImplementation((chunk: unknown) => {
    out.push(String(chunk));
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
    err.push(String(chunk));
    return true;
  });
});

afterEach(() => vi.restoreAllMocks());

const text = () => out.join("");
const errText = () => err.join("");
const pending = () => db.select().from(agentActions).all();

describe("runCommand — read", () => {
  it("status returns 0 and prints a header", async () => {
    expect(await runCommand(["status"], {})).toBe(0);
    expect(text()).toContain("round.sh status");
  });

  it("investors list reports an empty list", async () => {
    expect(await runCommand(["investors", "list"], {})).toBe(0);
    expect(text()).toContain("No investors yet.");
  });

  it("investors list shows seeded rows", async () => {
    db.insert(investors).values({ name: "Acme Ventures", status: "Researching" }).run();
    expect(await runCommand(["investors", "list"], {})).toBe(0);
    expect(text()).toContain("Acme Ventures");
    expect(text()).toContain("1 investors.");
  });

  it("tasks list reports no open tasks", async () => {
    expect(await runCommand(["tasks", "list"], {})).toBe(0);
    expect(text()).toContain("No open tasks.");
  });

  it("unknown command returns 1", async () => {
    expect(await runCommand(["bogus", "thing"], {})).toBe(1);
    expect(errText()).toContain("Unknown command");
  });
});

describe("runCommand — write (propose vs --yes)", () => {
  it("investors add proposes a pending investors.add", async () => {
    expect(await runCommand(["investors", "add"], { name: "Acme" })).toBe(0);
    const rows = pending();
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe("investors.add");
    expect(rows[0].status).toBe("pending");
    expect(text()).toContain("Proposed #");
  });

  it("investors add --yes applies immediately", async () => {
    expect(await runCommand(["investors", "add"], { name: "Acme", yes: true })).toBe(0);
    expect(db.select().from(investors).all().map((r) => r.name)).toContain("Acme");
    expect(text()).toContain("Applied proposal #");
  });

  it("investors add without --name returns 1 and writes nothing", async () => {
    expect(await runCommand(["investors", "add"], {})).toBe(1);
    expect(errText()).toContain("requires --name");
    expect(pending()).toHaveLength(0);
  });

  it("tasks add proposes a tasks.add", async () => {
    expect(await runCommand(["tasks", "add"], { text: "Follow up" })).toBe(0);
    expect(pending()[0].kind).toBe("tasks.add");
  });

  it("tasks add without --text returns 1", async () => {
    expect(await runCommand(["tasks", "add"], {})).toBe(1);
  });

  it("investors update proposes an investors.update", async () => {
    db.insert(investors).values({ name: "Acme" }).run();
    expect(await runCommand(["investors", "update"], { id: "1", status: "Met" })).toBe(0);
    expect(pending()[0].kind).toBe("investors.update");
  });

  it("investors update without --id returns 1", async () => {
    expect(await runCommand(["investors", "update"], { status: "Met" })).toBe(1);
  });

  it("meeting create without --investor returns 1", async () => {
    expect(await runCommand(["meeting", "create"], { date: "2026-01-01" })).toBe(1);
  });

  it("objections add proposes an objections.add", async () => {
    expect(await runCommand(["objections", "add"], { text: "Too early" })).toBe(0);
    expect(pending()[0].kind).toBe("objections.add");
  });
});

describe("runCommand — sync & refresh gating", () => {
  it("granola sync without a key returns 1", async () => {
    delete process.env.GRANOLA_API_KEY;
    expect(await runCommand(["granola", "sync"], {})).toBe(1);
    expect(errText()).toContain("GRANOLA_API_KEY");
  });

  it("refresh dry-run with no keys completes at exit 0", async () => {
    expect(await runCommand(["refresh"], {})).toBe(0);
    expect(text()).toContain("Dry run complete");
  });
});
