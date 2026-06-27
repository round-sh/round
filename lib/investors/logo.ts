/**
 * Source and cache an investor's mark (angel headshot or firm favicon) into
 * <workspace>/assets/logos/, returning the workspace-relative path to store in
 * `investors.logo`. The single source of truth for both the manual backfill
 * scripts (scripts/workspace/fetch-{avatars,logos}.ts) and the live app flows
 * (add investor + signals refresh), which call it best-effort so a miss is just
 * a monogram fallback, never an error.
 *
 * Source order:
 *   Angel  → unavatar.io/linkedin → unavatar.io/x → firm/personal favicon.
 *   else   → favicon (Google s2 sz=128, then direct /favicon.ico).
 *
 * LinkedIn auth-walls direct fetches (HTTP 999), so headshots go through
 * unavatar.io, which proxies public profile images; `?fallback=false` makes a
 * miss a clean 404 instead of a generated placeholder.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { Investor } from "@/db/schema";
import { slugify, workspaceRoot } from "@/lib/workspace/paths";

/** The subset of an investor row needed to source a mark. */
export type LogoCandidate = Pick<
  Investor,
  "name" | "type" | "linkedin" | "xHandle" | "website" | "link"
>;

/** "avatar" = unavatar only, "favicon" = domain only, "auto" = angel-aware order. */
export type LogoMode = "avatar" | "favicon" | "auto";

export type LogoFetchResult = { path: string; via: string };

/** Out-param so callers (the avatar script) can surface unavatar's rate limit. */
export type LogoFetchMeta = { rateLimited?: boolean };

// Aggregator/social domains that would yield the platform's icon, not the firm's.
const DENYLIST = [
  "linkedin.com",
  "twitter.com",
  "x.com",
  "crunchbase.com",
  "angellist.com",
  "wellfound.com",
  "signal.nfx.com",
  "medium.com",
  "substack.com",
  "youtube.com",
];

/** Personal-profile handle from a linkedin.com/in/... URL; null for company pages etc. */
export function linkedinHandle(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.match(/linkedin\.com\/in\/([^/?#]+)/i);
  if (!m) return null;
  const handle = m[1].trim();
  return handle.length > 0 ? handle : null;
}

/** Bare, denylist-filtered domain from a URL; null if none usable. */
export function domainOf(url: string | null | undefined): string | null {
  if (!url) return null;
  const cleaned = url
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#]/)[0];
  if (!cleaned.includes(".")) return null;
  if (DENYLIST.some((d) => cleaned === d || cleaned.endsWith(`.${d}`))) return null;
  return cleaned.toLowerCase();
}

/**
 * Reject obvious non-images. `rejectSvg` is set for unavatar (LinkedIn serves a
 * "ghost person" SVG for photoless profiles — a miss), but left off for favicons
 * where an SVG icon is a legitimate mark.
 */
export function looksLikeImage(bytes: Buffer, type: string, rejectSvg: boolean): boolean {
  if (bytes.length < 100) return false;
  if (rejectSvg && (type.includes("svg") || bytes.subarray(0, 256).toString().includes("<svg"))) {
    return false;
  }
  if (type.startsWith("image/")) return true;
  const png = bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const jpg = bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  const ico = bytes.subarray(0, 4).equals(Buffer.from([0x00, 0x00, 0x01, 0x00]));
  return png || jpg || ico;
}

/** File extension for an unavatar response (favicon sources use fixed extensions). */
export function extensionFor(type: string): string {
  if (type.includes("png")) return "png";
  if (type.includes("webp")) return "webp";
  return "jpg";
}

async function fetchBytes(
  url: string,
  timeoutMs: number,
  meta?: LogoFetchMeta,
): Promise<{ bytes: Buffer; type: string } | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: "follow" });
    // unavatar's free tier is ~25 req/24h per IP; flag it so the script summary
    // says "re-run tomorrow" instead of reading 429s as permanent misses.
    if (res.status === 429 && meta) meta.rateLimited = true;
    if (!res.ok) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    return { bytes, type: res.headers.get("content-type") ?? "" };
  } catch {
    return null;
  }
}

// Google's s2 service returns its default globe icon for unknown domains; fetch
// those bytes once so any investor result matching them reads as a miss.
let globeSentinel: Buffer | null | undefined;
async function googleGlobeSentinel(): Promise<Buffer | null> {
  if (globeSentinel !== undefined) return globeSentinel;
  const res = await fetchBytes(
    "https://www.google.com/s2/favicons?domain=no-such-domain-round-sh.invalid&sz=128",
    8000,
  );
  globeSentinel = res?.bytes ?? null;
  return globeSentinel;
}

function write(root: string, name: string, ext: string, bytes: Buffer): string {
  const logosDir = join(root, "assets", "logos");
  mkdirSync(logosDir, { recursive: true });
  const file = `${slugify(name)}.${ext}`;
  writeFileSync(join(logosDir, file), bytes);
  return join("assets", "logos", file);
}

async function tryUnavatar(
  root: string,
  inv: LogoCandidate,
  meta?: LogoFetchMeta,
): Promise<LogoFetchResult | null> {
  const sources: Array<{ url: string; via: string }> = [];
  const handle = linkedinHandle(inv.linkedin);
  if (handle) {
    sources.push({
      url: `https://unavatar.io/linkedin/${encodeURIComponent(handle)}?fallback=false`,
      via: `linkedin/${handle}`,
    });
  }
  if (inv.xHandle) {
    sources.push({
      url: `https://unavatar.io/x/${encodeURIComponent(inv.xHandle)}?fallback=false`,
      via: `x/${inv.xHandle}`,
    });
  }
  for (const src of sources) {
    // unavatar's LinkedIn provider scrapes on demand — slower than a favicon CDN.
    const res = await fetchBytes(src.url, 15000, meta);
    if (res && looksLikeImage(res.bytes, res.type, true)) {
      return { path: write(root, inv.name, extensionFor(res.type), res.bytes), via: src.via };
    }
  }
  return null;
}

async function tryFavicon(root: string, inv: LogoCandidate): Promise<LogoFetchResult | null> {
  const domain = domainOf(inv.website ?? inv.link);
  if (!domain) return null;

  const s2 = await fetchBytes(`https://www.google.com/s2/favicons?domain=${domain}&sz=128`, 8000);
  if (s2 && looksLikeImage(s2.bytes, s2.type, false)) {
    const sentinel = await googleGlobeSentinel();
    if (!(sentinel && s2.bytes.equals(sentinel))) {
      return { path: write(root, inv.name, "png", s2.bytes), via: domain };
    }
  }

  const direct = await fetchBytes(`https://${domain}/favicon.ico`, 8000);
  if (direct && looksLikeImage(direct.bytes, direct.type, false)) {
    return { path: write(root, inv.name, "ico", direct.bytes), via: `${domain}/favicon.ico` };
  }
  return null;
}

/**
 * Source and cache the best available mark for `inv`, returning the
 * workspace-relative path + the source it came from, or null on a miss (no
 * usable source, all fetches failed, or no active workspace). Never writes the
 * DB — the caller owns persistence. Does not check `inv.logo`; callers skip
 * rows that already have one.
 */
export async function fetchAndCacheInvestorLogo(
  inv: LogoCandidate,
  opts: { mode?: LogoMode; meta?: LogoFetchMeta } = {},
): Promise<LogoFetchResult | null> {
  const root = workspaceRoot();
  if (!root) return null;
  const mode = opts.mode ?? "auto";

  if (mode === "favicon") return tryFavicon(root, inv);
  if (mode === "avatar") return tryUnavatar(root, inv, opts.meta);

  // auto: angels lead with their personal photo, then fall back to a favicon.
  if (inv.type === "Angel") {
    const headshot = await tryUnavatar(root, inv, opts.meta);
    if (headshot) return headshot;
  }
  return tryFavicon(root, inv);
}
