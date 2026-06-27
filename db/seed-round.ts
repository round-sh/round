import { db } from "./index";
import { scenarios } from "./schema";
import { baseScenario } from "../lib/round/fixtures";
import { serializeScenario } from "../lib/round/serialize";
import type { ScenarioInput } from "../lib/round/types";

/**
 * Seed the itemized round scenarios as JSON documents: workbook "Base" plus two
 * compare variants. Idempotent. Run with: pnpm db:seed:round
 */
const variants: { name: string; isDefault: boolean; transform: (s: ScenarioInput) => ScenarioInput }[] = [
  { name: "Base", isDefault: true, transform: (s) => s },
  {
    name: "Sell 15% / round",
    isDefault: false,
    transform: (s) => ({ ...s, rounds: s.rounds.map((r) => (r.kind === "priced" ? { ...r, founderSecondaryPct: 0.15 } : r)) }),
  },
  {
    name: "Lean grants",
    isDefault: false,
    transform: (s) => ({ ...s, grants: s.grants.map((g) => ({ ...g, equityPctEach: g.equityPctEach / 2 })) }),
  },
];

function seed() {
  db.delete(scenarios).run();
  db.insert(scenarios)
    .values(
      variants.map((v) => ({
        name: v.name,
        isDefault: v.isDefault,
        data: serializeScenario(v.transform(baseScenario)),
      })),
    )
    .run();
  console.log(`Seeded ${variants.length} itemized scenarios (Base + ${variants.length - 1} variants).`);
}

seed();
