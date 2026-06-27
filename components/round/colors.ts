import type { Holder, HolderKind } from "@/lib/round/types";

/** Base color per holder kind. Investors cycle through an olive/lime ramp. */
const kindColors: Record<HolderKind, string> = {
  founder: "#4d5320", // olive-700
  cofounder: "#67762d", // olive-600
  investor: "#84953a", // olive-500 (overridden per-index below)
  esop: "#c9c7bc", // warm gray
  pool: "#e4e2da", // light line
  secondary: "#bcc66f", // olive-300
};

const investorRamp = ["#84953a", "#9de574", "#a3b049", "#6b7a28", "#bcc66f", "#d6dca0"];

/** Stable color for a holder; investor index cycles the ramp. */
export function holderColor(kind: HolderKind, investorIndex = 0): string {
  if (kind === "investor") return investorRamp[investorIndex % investorRamp.length];
  return kindColors[kind];
}

const kindRank: HolderKind[] = ["founder", "cofounder", "secondary", "investor", "esop", "pool"];

export function orderHolders(holders: Holder[]): Holder[] {
  return holders.slice().sort((a, b) => kindRank.indexOf(a.kind) - kindRank.indexOf(b.kind));
}

/** Attach a stable display color to each holder (investors get distinct ramp colors). */
export function withColors(holders: Holder[]): (Holder & { color: string })[] {
  let inv = 0;
  return orderHolders(holders).map((h) => ({ ...h, color: holderColor(h.kind, h.kind === "investor" ? inv++ : 0) }));
}
