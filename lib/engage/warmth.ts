import { eq } from "drizzle-orm";

import { db } from "../../db";
import { communications, xInteractions } from "../../db/schema";

/**
 * Per-investor warmth — how far along the X relationship is, derived from the
 * outbound touches the founder has banked (X replies/likes logged as
 * communications) and the reply-BACKS the investor has sent (reciprocity of type
 * reply/quote). This is the warmth loop the North Star is about: cold → aware →
 * warm → in-conversation, where "in-conversation" (they replied back) is the
 * trigger to ask for a meeting.
 */

export type WarmthStage = "cold" | "aware" | "warm" | "in-conversation";
export type Warmth = { stage: WarmthStage; touches: number; repliesBack: number };

function stageFor(touches: number, repliesBack: number): WarmthStage {
  if (touches >= 1 && repliesBack >= 1) return "in-conversation";
  if (touches >= 2) return "warm";
  if (touches >= 1 || repliesBack >= 1) return "aware";
  return "cold";
}

/** Build investorId → warmth for every investor with any X relationship signal. */
export function buildWarmthMap(): Map<number, Warmth> {
  const acc = new Map<number, { touches: number; repliesBack: number }>();
  const bump = (id: number, key: "touches" | "repliesBack") => {
    const e = acc.get(id) ?? { touches: 0, repliesBack: 0 };
    e[key] += 1;
    acc.set(id, e);
  };

  for (const t of db
    .select({ investorId: communications.investorId })
    .from(communications)
    .where(eq(communications.source, "xfeed"))
    .all()) {
    if (t.investorId != null) bump(t.investorId, "touches");
  }

  for (const b of db
    .select({ investorId: xInteractions.investorId, type: xInteractions.type })
    .from(xInteractions)
    .all()) {
    if (b.investorId != null && (b.type === "reply" || b.type === "quote")) bump(b.investorId, "repliesBack");
  }

  const out = new Map<number, Warmth>();
  for (const [id, v] of acc) out.set(id, { ...v, stage: stageFor(v.touches, v.repliesBack) });
  return out;
}
