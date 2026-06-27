/**
 * Discover prospective investors via Exa Websets and (optionally) insert them
 * into the local `investors` table.
 *
 * Usage:
 *   pnpm exa:discover -- --query "Pre-seed B2B SaaS funds NYC" --count 25
 *   pnpm exa:discover -- --query "..." --count 25 --write
 *
 * Default mode is preview: prints what would be written. Pass `--write` to
 * insert. New rows land with `status: "Not started"` so the dashboard funnel
 * picks them up like any seeded row.
 *
 * This is the canonical template — clone it for "enrich-existing-rows"
 * variants that read `db.select().from(investors)`, build per-row queries,
 * and patch missing columns instead of inserting.
 */

import { CreateEnrichmentParametersFormat } from "exa-js";

import { db } from "../../db/index";
import { investors, type NewInvestor } from "../../db/schema";
import {
  createWebset,
  listAllItems,
  waitUntilIdle,
  type CreateWebsetParameters,
  type Webset,
  type WebsetItem,
} from "../../lib/exa/client";

interface CliArgs {
  query: string;
  count: number;
  write: boolean;
}

const DEFAULT_QUERY = "Seed-stage venture funds investing in B2B SaaS";

function parseArgs(argv: string[]): CliArgs {
  let query = DEFAULT_QUERY;
  let count = 10;
  let write = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--query") query = argv[++i] ?? query;
    else if (a === "--count") count = Number(argv[++i] ?? count) || count;
    else if (a === "--write") write = true;
    else if (a === "--help" || a === "-h") {
      console.log(
        "Usage: pnpm exa:discover -- --query <text> [--count N] [--write]\n" +
          "  --query   natural-language investor profile (required-ish)\n" +
          "  --count   how many investors Exa should look for (default 10)\n" +
          "  --write   insert into local.db investors (default: preview only)",
      );
      process.exit(0);
    }
  }
  return { query, count, write };
}

/**
 * Enrichments map 1:1 to columns on the `investors` table. The `description`
 * is what Exa's enrichment agent reads, so it's worded as a direct prompt.
 */
const ENRICHMENTS: ReadonlyArray<{
  column: keyof NewInvestor;
  description: string;
  format: CreateEnrichmentParametersFormat;
  options?: { label: string }[];
}> = [
  {
    column: "hq",
    description: "Headquarters as 'City, Country'",
    format: CreateEnrichmentParametersFormat.text,
  },
  {
    column: "stage",
    description: "Investment stage focus, e.g. Pre-seed | Seed | Series A | Multi-stage",
    format: CreateEnrichmentParametersFormat.text,
  },
  {
    column: "checkSize",
    description: "Typical check size as a USD range, e.g. '$250k-$1M'",
    format: CreateEnrichmentParametersFormat.text,
  },
  {
    column: "leadsRound",
    description: "Does the firm typically lead rounds?",
    format: CreateEnrichmentParametersFormat.options,
    options: [
      { label: "Yes" },
      { label: "Yes (small)" },
      { label: "Some" },
      { label: "No" },
      { label: "n/a" },
      { label: "Alt-anchor" },
    ],
  },
  {
    column: "notableBets",
    description: "3-5 notable portfolio companies, comma-separated, in 20 words or less",
    format: CreateEnrichmentParametersFormat.text,
  },
  {
    column: "contact",
    description: "Best public partner email or generic investments@firm.com",
    format: CreateEnrichmentParametersFormat.email,
  },
];

async function main() {
  const args = parseArgs(process.argv.slice(2));

  console.log(`Creating webset for: "${args.query}" (count=${args.count})`);

  const params: CreateWebsetParameters = {
    search: {
      query: args.query,
      count: args.count,
      entity: { type: "company" },
    },
    enrichments: ENRICHMENTS.map(({ description, format, options }) =>
      options ? { description, format, options } : { description, format },
    ),
  };

  const created = await createWebset(params);
  console.log(`  webset id: ${created.id}  (dashboard: ${created.dashboardUrl})`);

  // Map enrichmentId -> column once we know what the API minted.
  const enrichmentIdToColumn = mapEnrichmentIdsToColumns(created);

  console.log("Waiting for webset to become idle (search + enrichment)...");
  const idle = await waitUntilIdle(created.id, {
    onPoll: (s) => process.stdout.write(`  status=${s}\r`),
  });
  process.stdout.write("\n");
  console.log(`  done. status=${idle.status}`);

  // Re-derive in case the SDK minted enrichment ids only at idle-time.
  const finalIdMap = { ...enrichmentIdToColumn, ...mapEnrichmentIdsToColumns(idle) };

  const items = await listAllItems(created.id);
  console.log(`Fetched ${items.length} items`);

  const rows = items.map((item) => itemToInvestor(item, finalIdMap, args.query));
  printPreview(rows);

  if (!args.write) {
    console.log("\nPreview only. Re-run with --write to insert.");
    return;
  }

  if (rows.length === 0) {
    console.log("Nothing to insert.");
    return;
  }

  db.insert(investors).values(rows).run();
  console.log(`Inserted ${rows.length} new investor rows.`);
}

function mapEnrichmentIdsToColumns(webset: Webset): Record<string, keyof NewInvestor> {
  const out: Record<string, keyof NewInvestor> = {};
  for (const enrichment of webset.enrichments ?? []) {
    const match = ENRICHMENTS.find((e) => e.description === enrichment.description);
    if (match) out[enrichment.id] = match.column;
  }
  return out;
}

function itemToInvestor(
  item: WebsetItem,
  enrichmentIdToColumn: Record<string, keyof NewInvestor>,
  sourceQuery: string,
): NewInvestor {
  const row: NewInvestor = {
    name: deriveName(item),
    type: "Fund", // best-effort default; user can refine
    link: deriveUrl(item) ?? null,
    notes: `Imported via Exa websets — query: ${sourceQuery}`,
    status: "Not started",
  };

  for (const result of item.enrichments ?? []) {
    const column = enrichmentIdToColumn[result.enrichmentId];
    if (!column) continue;
    const value = result.result?.[0] ?? null;
    if (value == null) continue;
    // Schema columns this script writes are all `text` except `fit`/`rank`.
    // Cast through `unknown` keeps the strict NewInvestor types honest.
    (row as Record<string, unknown>)[column] = value;
  }

  return row;
}

function deriveName(item: WebsetItem): string {
  const props = item.properties;
  if (props.type === "company") return props.company.name;
  if (props.type === "person") return props.person.name;
  if (props.type === "custom") return props.custom.title ?? props.url;
  return props.url;
}

function deriveUrl(item: WebsetItem): string | null {
  return item.properties.url ?? null;
}

function printPreview(rows: NewInvestor[]) {
  if (rows.length === 0) {
    console.log("No items.");
    return;
  }
  console.log("\nPreview (first 10):");
  for (const r of rows.slice(0, 10)) {
    console.log(
      `  - ${r.name}  [${r.hq ?? "?"}]  stage=${r.stage ?? "?"}  check=${r.checkSize ?? "?"}  leads=${r.leadsRound ?? "?"}`,
    );
  }
  if (rows.length > 10) console.log(`  ...and ${rows.length - 10} more`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
