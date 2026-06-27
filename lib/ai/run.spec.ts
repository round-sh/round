import { describe, expect, it } from "vitest";

import { extractJson } from "./run";

/**
 * extractJson is the shared parser the lib/ai/* modules lean on to pull a JSON
 * object out of a model reply — consolidated from two copy-pasted definitions.
 * These cases lock its behavior so the consolidation can't silently drift:
 * a clean object, an object embedded in prose, and the failure modes (no object,
 * malformed JSON, non-object JSON) that must return null. No network calls.
 */
describe("extractJson", () => {
  it("parses a clean JSON object", () => {
    expect(extractJson('{"subject":"hi","body":"there"}')).toEqual({
      subject: "hi",
      body: "there",
    });
  });

  it("extracts the first JSON object embedded in prose", () => {
    const reply = 'Here is the draft you asked for:\n\n{"subject":"x","body":"y"}\n\nLet me know!';
    expect(extractJson(reply)).toEqual({ subject: "x", body: "y" });
  });

  it("greedily spans to the last closing brace (nested objects)", () => {
    expect(extractJson('prefix {"a":1,"b":{"c":2}} suffix')).toEqual({
      a: 1,
      b: { c: 2 },
    });
  });

  it("returns null when there is no object at all", () => {
    expect(extractJson("no json here, just words")).toBeNull();
  });

  it("returns null for an empty string", () => {
    expect(extractJson("")).toBeNull();
  });

  it("returns null when the braces wrap malformed JSON", () => {
    expect(extractJson('{"subject": "unterminated, "body": }')).toBeNull();
  });

  it("parses an empty object", () => {
    expect(extractJson("{}")).toEqual({});
  });
});
