import { describe, expect, it } from "vitest";

import { parseInvestorsImport } from "./import";

describe("parseInvestorsImport", () => {
  it("parses CSV with a header row and maps aliases", () => {
    const { rows, errors } = parseInvestorsImport(
      "name,type,hq,check size,website,x\nAcme Capital,Fund,SF,$250k,https://acme.vc,@AcmeVC",
    );
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: "Acme Capital",
      type: "Fund",
      hq: "SF",
      checkSize: "$250k",
      website: "https://acme.vc",
      xHandle: "acmevc",
    });
  });

  it("treats a bare list as one name per line", () => {
    const { rows } = parseInvestorsImport("Jane Angel\nBob Capital\n\nCarol Ventures");
    expect(rows.map((r) => r.name)).toEqual(["Jane Angel", "Bob Capital", "Carol Ventures"]);
  });

  it("honors quoted fields containing commas", () => {
    const { rows } = parseInvestorsImport('name,hq\n"Foo, Bar & Co",New York');
    expect(rows[0]).toMatchObject({ name: "Foo, Bar & Co", hq: "New York" });
  });

  it("reports rows missing a name and skips them", () => {
    const { rows, errors } = parseInvestorsImport("name,hq\n,SF\nReal Fund,NYC");
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe("Real Fund");
    expect(errors).toHaveLength(1);
  });

  it("parses fit as a number", () => {
    const { rows } = parseInvestorsImport("name,fit\nAcme,8");
    expect(rows[0].fit).toBe(8);
  });
});
