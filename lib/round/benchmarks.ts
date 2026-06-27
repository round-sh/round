/**
 * Revenue benchmarks for the round studio — the cited, dated reference data that
 * turns a valuation into an implied ARR band ("to support this market cap, you
 * need roughly this much ARR"). Two tracks are held separately: AI-native (the
 * default, since round.sh targets AI founders) and a general-SaaS baseline.
 *
 * Three datasets per track:
 *  - `multiple`  — forward-ARR multiple at each funding stage (post-money ÷ multiple → implied ARR)
 *  - `typicalArr`— the ARR companies *actually* have at that stage (the realism cross-check)
 *  - exit multiples by stance (conservative / base / optimistic)
 *
 * These are estimates that move every quarter — `BENCHMARKS_AS_OF` + `BENCHMARK_SOURCES`
 * are surfaced in the UI so a founder reads them as a dated snapshot, not gospel.
 *
 * Sources (2025–2026): a16z enterprise-AI ARR benchmarks; Stripe "Indexing the AI
 * Economy"; Bessemer State of AI 2025 + Cloud 100 (24× AI vs 19× non-AI ARR);
 * Carta State of Private Markets; ICONIQ State of AI; Meritech Software Pulse
 * (equal-weighted median ~3.3–3.7× vs cap-weighted ~8×); Aventis SaaS/AI multiples;
 * Finro AI multiples Q1-2026.
 */

export type RevenueSegment = "ai_native" | "saas";
export type ExitStance = "conservative" | "base" | "optimistic";
export type FundingStage =
  | "pre_seed"
  | "seed"
  | "series_a"
  | "series_b"
  | "series_c"
  | "growth";

/** A low/mid/high range — used for both multiples and ARR figures. */
export interface Band {
  low: number;
  mid: number;
  high: number;
}

export interface StageBenchmark {
  stage: FundingStage;
  label: string;
  /** Forward-ARR valuation multiple at this stage. */
  multiple: Band;
  /** ARR companies typically have when raising this stage ($). */
  typicalArr: Band;
  /** Below this ARR ($) a raise at this stage is hard regardless of valuation; 0 = no floor. */
  arrFloor: number;
}

export const STAGE_ORDER: FundingStage[] = [
  "pre_seed",
  "seed",
  "series_a",
  "series_b",
  "series_c",
  "growth",
];

export const STAGE_LABEL: Record<FundingStage, string> = {
  pre_seed: "Pre-seed",
  seed: "Seed",
  series_a: "Series A",
  series_b: "Series B",
  series_c: "Series C",
  growth: "Growth",
};

const M = (low: number, mid: number, high: number): Band => ({ low, mid, high });
const ARR = (low: number, mid: number, high: number): Band => ({ low, mid, high });

/**
 * Stage benchmarks per track. AI-native carries the ~1.3–1.5× multiple premium
 * and the compressed time-to-ARR the 2025–2026 data shows; SaaS is the steadier
 * baseline. Seed multiples are loose (most seed companies are pre-/low-revenue)
 * — the `arrFloor` and `typicalArr` band carry more signal there than the multiple.
 */
export const STAGE_BENCHMARKS: Record<RevenueSegment, StageBenchmark[]> = {
  ai_native: [
    { stage: "pre_seed", label: STAGE_LABEL.pre_seed, multiple: M(15, 30, 50), typicalArr: ARR(0, 300_000, 1_000_000), arrFloor: 0 },
    { stage: "seed", label: STAGE_LABEL.seed, multiple: M(15, 25, 40), typicalArr: ARR(0, 2_100_000, 5_300_000), arrFloor: 1_000_000 },
    { stage: "series_a", label: STAGE_LABEL.series_a, multiple: M(18, 28, 40), typicalArr: ARR(1_000_000, 3_000_000, 5_000_000), arrFloor: 1_000_000 },
    { stage: "series_b", label: STAGE_LABEL.series_b, multiple: M(18, 28, 38), typicalArr: ARR(5_000_000, 7_500_000, 10_000_000), arrFloor: 4_000_000 },
    { stage: "series_c", label: STAGE_LABEL.series_c, multiple: M(12, 20, 30), typicalArr: ARR(15_000_000, 25_000_000, 40_000_000), arrFloor: 12_000_000 },
    { stage: "growth", label: STAGE_LABEL.growth, multiple: M(10, 16, 25), typicalArr: ARR(40_000_000, 75_000_000, 150_000_000), arrFloor: 30_000_000 },
  ],
  saas: [
    { stage: "pre_seed", label: STAGE_LABEL.pre_seed, multiple: M(10, 15, 20), typicalArr: ARR(0, 100_000, 500_000), arrFloor: 0 },
    { stage: "seed", label: STAGE_LABEL.seed, multiple: M(10, 15, 20), typicalArr: ARR(0, 300_000, 500_000), arrFloor: 250_000 },
    { stage: "series_a", label: STAGE_LABEL.series_a, multiple: M(8, 12, 18), typicalArr: ARR(1_000_000, 1_500_000, 2_000_000), arrFloor: 1_000_000 },
    { stage: "series_b", label: STAGE_LABEL.series_b, multiple: M(8, 13, 18), typicalArr: ARR(5_000_000, 6_500_000, 8_000_000), arrFloor: 4_000_000 },
    { stage: "series_c", label: STAGE_LABEL.series_c, multiple: M(6, 10, 15), typicalArr: ARR(15_000_000, 22_000_000, 30_000_000), arrFloor: 12_000_000 },
    { stage: "growth", label: STAGE_LABEL.growth, multiple: M(5, 8, 12), typicalArr: ARR(30_000_000, 60_000_000, 120_000_000), arrFloor: 25_000_000 },
  ],
};

/**
 * Exit revenue multiples by stance. The AI track is roughly a 1.5–3× premium on
 * SaaS, in line with the public-comp spread. Note the SaaS "base" sits near the
 * cap-weighted winners cohort (~8×); the conservative stance reflects the honest
 * equal-weighted median (~4–6×). The stance toggle makes that choice explicit.
 */
export const EXIT_MULTIPLES: Record<RevenueSegment, Record<ExitStance, Band>> = {
  ai_native: {
    conservative: M(8, 10, 12),
    base: M(12, 15, 18),
    optimistic: M(20, 27, 35),
  },
  saas: {
    conservative: M(4, 5, 6),
    base: M(7, 8.5, 10),
    optimistic: M(12, 15, 18),
  },
};

export const STANCE_LABEL: Record<ExitStance, string> = {
  conservative: "Conservative",
  base: "Base",
  optimistic: "Optimistic",
};

export const SEGMENT_LABEL: Record<RevenueSegment, string> = {
  ai_native: "AI-native",
  saas: "SaaS",
};

/**
 * Growth flex on the exit multiple: each +10 pts of YoY growth at exit adds ~1×
 * to the revenue multiple (the Rule-of-40 sensitivity from the public comps).
 * Centered on a 40% baseline; the multiple is floored at 2× so it never collapses.
 */
export const GROWTH_BASELINE = 0.4;
export const MULTIPLE_PER_10PTS_GROWTH = 1.0;
export const MIN_EXIT_MULTIPLE = 2;

/** The ARR scale companies typically reach before an IPO today (context only). */
export const IPO_ARR_BAR = { low: 400_000_000, high: 800_000_000 } as const;

export const BENCHMARKS_AS_OF = "2026-06";

export interface BenchmarkSource {
  label: string;
  url: string;
  date: string;
}

export const BENCHMARK_SOURCES: BenchmarkSource[] = [
  { label: "a16z — Enterprise AI ARR benchmarks", url: "https://a16z.com/", date: "2025" },
  { label: "Stripe — Indexing the AI Economy", url: "https://stripe.com/blog/inside-the-growth-of-the-top-ai-companies-on-stripe", date: "Jun 2025" },
  { label: "Bessemer — State of AI 2025", url: "https://www.bvp.com/atlas/the-state-of-ai-2025", date: "Aug 2025" },
  { label: "Bessemer — Cloud 100 Benchmarks", url: "https://www.bvp.com/", date: "2025" },
  { label: "Carta — State of Private Markets", url: "https://carta.com/data/", date: "Q4 2025" },
  { label: "ICONIQ — State of AI", url: "https://www.iconiq.com/growth/reports/2025-state-of-ai", date: "2025" },
  { label: "Meritech — Software Pulse", url: "https://www.meritechcapital.com/benchmarking", date: "May 2026" },
  { label: "Aventis Advisors — SaaS & AI multiples", url: "https://aventis-advisors.com/ai-valuation-multiples/", date: "May 2026" },
  { label: "Finro — AI valuation multiples", url: "https://www.finrofca.com/", date: "Q1 2026" },
];

/** The benchmark row for a given segment + stage. */
export function stageBenchmark(segment: RevenueSegment, stage: FundingStage): StageBenchmark {
  return STAGE_BENCHMARKS[segment].find((b) => b.stage === stage) ?? STAGE_BENCHMARKS[segment][0];
}

const STAGE_PATTERNS: { stage: FundingStage; re: RegExp }[] = [
  { stage: "pre_seed", re: /pre[\s-]?seed|angel/i },
  { stage: "series_c", re: /series\s*c\b|\bc\b|c[-\s]?round/i },
  { stage: "series_b", re: /series\s*b\b|\bb\b|b[-\s]?round/i },
  { stage: "series_a", re: /series\s*a\b|\ba\b|a[-\s]?round/i },
  { stage: "growth", re: /growth|series\s*[d-z]\b|pre[\s-]?ipo|mezz/i },
  { stage: "seed", re: /seed/i },
];

/**
 * Map a (possibly free-typed) round to a funding stage. Name patterns win — "Seed"
 * is "seed" wherever it sits — and a round with no recognizable name falls back to
 * its position among priced rounds (seed → A → B → …).
 */
export function classifyStage(name: string, index: number, total: number): FundingStage {
  for (const { stage, re } of STAGE_PATTERNS) {
    if (re.test(name)) return stage;
  }
  // Position-based fallback: assume the ladder starts at seed and climbs.
  const byOrder: FundingStage[] = ["seed", "series_a", "series_b", "series_c", "growth"];
  if (index >= byOrder.length) return "growth";
  // A single priced round is most likely a seed; otherwise climb from seed.
  void total;
  return byOrder[index] ?? "growth";
}
