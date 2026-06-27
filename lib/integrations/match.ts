import type { Contact, Investor } from "../../db/schema";

/**
 * Shared attendee→investor matcher for external meeting syncs (Granola notes,
 * Cal.com bookings). Given a meeting's attendees + title, find the CRM investor
 * it belongs to — or null, in which case the meeting is never proposed.
 *
 * Matching is signal-based, strongest first (max wins, all hits recorded):
 *
 *   1.0  attendee email == a contact email extracted from the investor row
 *   0.9  attendee email domain == an investor (non-freemail) domain
 *   0.8  attendee name ≈ a contact person name (token-set equality, ≥2 tokens)
 *   0.7  meeting title contains the firm name (full, or its distinctive part —
 *        generic suffixes like Fund/Ventures/Capital stripped, so a "Kickstart
 *        VC" title matches the "Kickstart Fund" CRM row; quick ad-hoc Granola
 *        notes often have NO attendee/calendar data, leaving only the title)
 *   0.6  attendee display name contains the full firm name
 *
 * Only scores ≥ MATCH_THRESHOLD (0.7) produce a match — 0.6 alone never
 * proposes. Distinctive firm parts are matched on token boundaries and must be
 * ≥5 chars, so "Array Ventures" needs the literal token "array" in the title —
 * a real false-positive source, which is why title-only matches are labeled
 * medium confidence. The founder's approval queue is the last line of defense.
 */

export type ExternalMeeting = {
  source: "granola" | "calcom" | "matcap";
  externalId: string;
  title: string | null;
  startISO: string | null;
  attendees: { name?: string | null; email?: string | null }[];
  /** The note owner / booking host — them and their teammates never match. */
  selfEmail?: string | null;
};

export type MatchResult = {
  investorId: number;
  investorName: string;
  score: number;
  confidence: "high" | "medium";
  reasons: string[];
};

export const MATCH_THRESHOLD = 0.7;

/** Personal-email providers — never treated as an investor's identifying domain. */
const FREEMAIL = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "yahoo.com",
  "ymail.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "proton.me",
  "protonmail.com",
  "pm.me",
  "aol.com",
  "hey.com",
  "fastmail.com",
]);

/** Email matcher, exported so the contacts backfill parses identically. */
export const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** Generic firm-name suffix tokens — never identifying on their own. */
const GENERIC_FIRM_TOKENS = new Set([
  "fund",
  "funds",
  "venture",
  "ventures",
  "capital",
  "vc",
  "partners",
  "labs",
  "co",
  "company",
  "llc",
  "lp",
  "inc",
  "group",
  "management",
  "holdings",
  "investments",
  "collective",
  "angels",
  "syndicate",
  "the",
]);

/**
 * The identifying part of a firm name, with generic suffixes stripped:
 * "Kickstart Fund" → "kickstart", "First Round Capital" → "first round".
 * Null when what remains is too short to be distinctive.
 */
function distinctiveFirmPhrase(firmNorm: string): string | null {
  const tokens = firmNorm.split(" ").filter((t) => !GENERIC_FIRM_TOKENS.has(t));
  const phrase = tokens.join(" ");
  if (phrase === firmNorm) return null; // nothing stripped — full-name match covers it
  return phrase.length >= 5 ? phrase : null;
}

/** Token-boundary phrase containment: "kickstart" ∈ "kickstart vc strategy". */
function containsPhrase(haystackNorm: string, phrase: string): boolean {
  return ` ${haystackNorm} `.includes(` ${phrase} `);
}

/** Lowercase, strip diacritics and punctuation, collapse whitespace. */
export function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Sorted-token key, so "Jane van Doe" == "van doe, Jane". */
function tokenSetKey(normalized: string): string {
  return normalized.split(" ").filter(Boolean).sort().join(" ");
}

function emailDomain(email: string): string | null {
  const at = email.lastIndexOf("@");
  if (at === -1) return null;
  return email.slice(at + 1).toLowerCase().replace(/^www\./, "") || null;
}

/** Hostname of a URL-ish string ("https://x.com/a", "x.com"), sans www. */
function urlDomain(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
    return u.hostname.toLowerCase().replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

/**
 * Person-name candidates from the free-text `contact` field. The field is
 * prose like "Pete Soderling (Founding Partner), Jane Doe" — split on common
 * separators, drop parentheticals, keep names with ≥2 tokens (first + last)
 * so single words never match a person.
 */
export function contactPersonNames(contact: string): string[] {
  return contact
    .split(/[,;·•|/]|—|&| and /i)
    .map((seg) => seg.replace(/\(.*?\)?$/, "").replace(EMAIL_RE, ""))
    .map(normalize)
    .filter((n) => n.split(" ").length >= 2);
}

export type InvestorIndex = {
  /** contact email -> investor ids */
  emails: Map<string, number[]>;
  /** non-freemail domain -> investor ids */
  domains: Map<string, number[]>;
  /** token-set key of a contact person name -> investor ids */
  personNames: Map<string, number[]>;
  /** investor id -> normalized full firm name (only when long enough to match) */
  firmNames: Map<number, string>;
  /** investor id -> distinctive firm phrase (generic suffixes stripped) */
  firmDistinctive: Map<number, string>;
  /** investor id -> display name */
  names: Map<number, string>;
  /** normalized X handle (no "@", lowercase) -> investor id — for the Engage feed */
  handles: Map<string, number>;
};

/**
 * Normalize an X/Twitter handle for exact matching: strip a leading "@", a full
 * profile URL down to its last path segment, and lowercase. Returns "" for junk.
 */
export function normalizeHandle(raw: string | null | undefined): string {
  if (!raw) return "";
  let h = raw.trim();
  if (h.includes("/")) h = h.split(/[?#]/)[0].replace(/\/+$/, "").split("/").pop() ?? "";
  return h.replace(/^@/, "").toLowerCase().trim();
}

/** Resolve a post author's handle to a CRM investor id (exact match), or null. */
export function matchByHandle(handle: string | null | undefined, index: InvestorIndex): number | null {
  const norm = normalizeHandle(handle);
  if (!norm) return null;
  return index.handles.get(norm) ?? null;
}

/**
 * Build the lookup index once per sync from the full investor list. `contacts`
 * (the structured people on each org) feed the same email/domain/person-name
 * maps as the free-text `contact` parse, so a meeting attendee that matches a
 * person on an org resolves to that org — the free-text parse stays as a
 * fallback for orgs whose people haven't been backfilled yet.
 */
export function buildInvestorIndex(rows: Investor[], contacts: Contact[] = []): InvestorIndex {
  const index: InvestorIndex = {
    emails: new Map(),
    domains: new Map(),
    personNames: new Map(),
    firmNames: new Map(),
    firmDistinctive: new Map(),
    names: new Map(),
    handles: new Map(),
  };

  const add = (map: Map<string, number[]>, key: string, id: number) => {
    const list = map.get(key);
    if (list) {
      if (!list.includes(id)) list.push(id);
    } else {
      map.set(key, [id]);
    }
  };

  for (const inv of rows) {
    index.names.set(inv.id, inv.name);

    const text = [inv.contact ?? "", inv.notes ?? ""].join(" ");
    for (const email of text.match(EMAIL_RE) ?? []) {
      add(index.emails, email.toLowerCase(), inv.id);
      const dom = emailDomain(email);
      if (dom && !FREEMAIL.has(dom)) add(index.domains, dom, inv.id);
    }

    for (const url of [inv.website, inv.link]) {
      if (!url) continue;
      const dom = urlDomain(url);
      // Social hosts identify the platform, not the firm.
      if (dom && !FREEMAIL.has(dom) && !/(linkedin|twitter|x)\.com$/.test(dom)) {
        add(index.domains, dom, inv.id);
      }
    }

    if (inv.contact) {
      for (const name of contactPersonNames(inv.contact)) {
        add(index.personNames, tokenSetKey(name), inv.id);
      }
    }

    // Whole normalized firm name only — and only when distinctive enough
    // (≥2 tokens or ≥5 chars) to scan for inside titles / display names.
    const firm = normalize(inv.name);
    if (firm && (firm.includes(" ") || firm.length >= 5)) {
      index.firmNames.set(inv.id, firm);
      const distinctive = distinctiveFirmPhrase(firm);
      if (distinctive) index.firmDistinctive.set(inv.id, distinctive);
    }

    // X handle on the org row — the Engage feed resolves a post author to its
    // CRM org by exact handle. The org's own handle wins over a contact's below.
    const orgHandle = normalizeHandle(inv.xHandle);
    if (orgHandle) index.handles.set(orgHandle, inv.id);
  }

  // Structured people feed the same maps as the free-text parse above, so a
  // contact email gives the same 1.0 hit (domain 0.9, name 0.8) for its org.
  for (const c of contacts) {
    const email = c.email?.trim().toLowerCase();
    if (email) {
      add(index.emails, email, c.investorId);
      const dom = emailDomain(email);
      if (dom && !FREEMAIL.has(dom)) add(index.domains, dom, c.investorId);
    }
    const name = normalize(c.name);
    if (name.split(" ").filter(Boolean).length >= 2) {
      add(index.personNames, tokenSetKey(name), c.investorId);
    }
    // Contact's X handle — only when the org didn't already claim that handle.
    const handle = normalizeHandle(c.xHandle);
    if (handle && !index.handles.has(handle)) index.handles.set(handle, c.investorId);
  }

  return index;
}

/**
 * Match one external meeting against the index. Returns the best investor at
 * or above MATCH_THRESHOLD with the signals that fired, or null. A runner-up
 * within 0.05 is flagged in `reasons` so the founder sees the ambiguity in
 * the approval queue.
 */
export function matchInvestor(m: ExternalMeeting, index: InvestorIndex): MatchResult | null {
  const selfDomain = m.selfEmail ? emailDomain(m.selfEmail) : null;
  const attendees = m.attendees.filter((a) => {
    const email = a.email?.toLowerCase();
    if (!email) return true;
    if (m.selfEmail && email === m.selfEmail.toLowerCase()) return false;
    // Teammates share the founder's company domain; keep freemail attendees
    // (a gmail-using founder must not filter out gmail-using angels).
    const dom = emailDomain(email);
    return !(selfDomain && dom === selfDomain && !FREEMAIL.has(selfDomain));
  });

  // investor id -> best score + reasons
  const scores = new Map<number, { score: number; reasons: string[] }>();
  const hit = (id: number, score: number, reason: string) => {
    const cur = scores.get(id);
    if (!cur) {
      scores.set(id, { score, reasons: [reason] });
    } else {
      cur.score = Math.max(cur.score, score);
      if (!cur.reasons.includes(reason)) cur.reasons.push(reason);
    }
  };

  for (const a of attendees) {
    const email = a.email?.toLowerCase();
    if (email) {
      for (const id of index.emails.get(email) ?? []) {
        hit(id, 1.0, `attendee email ${email} is the contact email`);
      }
      const dom = emailDomain(email);
      if (dom && !FREEMAIL.has(dom)) {
        for (const id of index.domains.get(dom) ?? []) {
          hit(id, 0.9, `attendee email domain ${dom}`);
        }
      }
    }
    const name = a.name ? normalize(a.name) : "";
    if (name && name.split(" ").length >= 2) {
      for (const id of index.personNames.get(tokenSetKey(name)) ?? []) {
        hit(id, 0.8, `attendee name "${a.name}" matches the contact`);
      }
    }
  }

  const title = m.title ? normalize(m.title) : "";
  const attendeeNames = attendees.map((a) => (a.name ? normalize(a.name) : "")).filter(Boolean);
  for (const [id, firm] of index.firmNames) {
    if (title && containsPhrase(title, firm)) {
      hit(id, 0.7, `title contains "${index.names.get(id)}"`);
    }
    if (attendeeNames.some((n) => containsPhrase(n, firm))) {
      hit(id, 0.6, `attendee display name contains "${index.names.get(id)}"`);
    }
  }
  if (title) {
    for (const [id, phrase] of index.firmDistinctive) {
      if (containsPhrase(title, phrase)) {
        hit(id, 0.7, `title mentions "${phrase}" (${index.names.get(id)})`);
      }
    }
  }

  const ranked = [...scores.entries()]
    .map(([id, s]) => ({ id, ...s }))
    .sort((a, b) => b.score - a.score);
  const best = ranked[0];
  if (!best || best.score < MATCH_THRESHOLD) return null;

  const reasons = [...best.reasons];
  const runnerUp = ranked[1];
  if (runnerUp && best.score - runnerUp.score < 0.05) {
    reasons.push(`ambiguous with ${index.names.get(runnerUp.id)}`);
  }

  return {
    investorId: best.id,
    investorName: index.names.get(best.id) ?? `#${best.id}`,
    score: best.score,
    confidence: best.score >= 0.9 ? "high" : "medium",
    reasons,
  };
}
