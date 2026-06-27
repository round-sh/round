# Performance & the local-first architecture

Status: in progress

## Symptom

Initial load "spins" for 10s+ in dev; navigation feels heavy. First instinct
was compile time; that's half the story.

## Diagnosis — two independent cost centers

### 1. Dev compile (the visible 10s) — *client* graph, not server

Turbopack compiles a route's full module graph on first hit. The earlier fix
(`serverExternalPackages` for drizzle / isomorphic-git / anthropic / exa) only
touches the **server** graph, so it couldn't move the number much. The 10s is
mostly the **client** graph of the first route (`/overview`):

- **`radix-ui` unified barrel** — imported in 13 files as `import { X } from "radix-ui"`.
  The barrel forces resolution of the entire package. Turbopack does **not**
  auto-optimize this one (it does auto-optimize `lucide-react`).
- **`motion`** (37 files) and **`lucide-react`** (78 files) — barrel-style.
- No `experimental.optimizePackageImports` was configured.
- `recharts`, `monaco`, `xterm`, `react-markdown` are heavy but already
  **off** the `/overview` critical path (their own routes / already dynamic).

Fix: `optimizePackageImports` rewrites barrels to deep imports so only the
used submodules compile. This is the dominant lever for the 10s.

### 2. Per-request runtime — modest today, but the wrong *shape*

Real but smaller (tens of ms, not seconds). Worth fixing because the shape is
what makes "local-first" feel un-local:

- **DB Proxy re-resolves the workspace on every `db.*` access** —
  `readFileSync(~/.round/active-workspace.json)` + `JSON.parse` + `existsSync`
  per access. ~1 access per query, so ~N small reads per render. Wasteful;
  memoize with explicit invalidation on workspace switch.
- **`(app)` shell is `force-dynamic` and walks the full workspace tree every
  request** — 1,716 entries on the live workspace, **1,300 inside `.git`**,
  eager, depth-12, on every navigation. Exclude VCS/noise; later make lazy.
- Every page is `force-dynamic` SSR against SQLite — no caching, no streaming.

## Why the architecture is wrong for local-first

The app is a **traditional server-render-everything web app wrapped in
Electron**. Every click is a Node round-trip that re-queries SQLite and
re-walks the filesystem. Local-first should be the inverse: data is *right
there*, reads are instant, and the server is reserved for mutations and heavy
work — not on the critical path of every paint.

## Plan (staged)

### Tier 1 — compile (done in this pass)
- [x] `experimental.optimizePackageImports: ["radix-ui", "motion", "lucide-react", "recharts"]`
- Keep heavy islands (monaco/xterm/recharts/markdown) route-local / dynamic.

### Tier 2 — runtime hygiene (done in this pass)
- [x] Memoize active-workspace resolution; invalidate on switch (no per-access fs read).
- [x] Exclude `.git` / `node_modules` / `.next` from the workspace tree walk.

### Tier 3 — DB growth + React best-practices pass (this pass)

Audited every Drizzle query (per-table filter/sort/join map) and reviewed
against Vercel's `react-best-practices` skill (vercel-labs/agent-skills).

**Shipped:**
- [x] **Connection pragmas** (`db/index.ts`) — `synchronous=NORMAL`,
  `busy_timeout=5000`, `cache_size=16MB`, `temp_store=MEMORY`,
  `mmap_size=256MB`. Tunes a local file that grows over a raise and is now
  touched by app + CLI + agent.
- [x] **12 indexes** (`db/schema.ts` → migration `0012`) on the real access
  paths the audit found: per-investor FK lookups (`investor_signals`,
  `meetings`, `tasks`, `objections`, `outreach_drafts` on `investor_id`), the
  `(investor_id, url)` signal-dedup composite, the funnel `investors(status)`,
  the list sort `investors(rank, name)`, the `tasks(status, done_at)` board
  lane, and the agent-queue `agent_actions(status, kind)`/`(kind)`. Verified
  with `EXPLAIN QUERY PLAN`: target queries now `SEARCH ... USING INDEX`, not
  `SCAN`. These matter for the tables that grow unbounded over a raise
  (signals, agent actions, per-investor activity).

**Key finding that reframed the rest:** `better-sqlite3` is **synchronous**.
The "6 sequential queries" in `getInvestorDetail` etc. have no `await` between
them — `Promise.all` is a no-op there. Vercel's section-1 waterfall rules
target *async* I/O (fetch, fs/promises, Anthropic/Exa SDKs), not local SQLite.
So once indexed, the read path is sub-ms and is **not** the runtime bottleneck;
the entity tables (investors/scenarios/round_sources) are also inherently small
at fundraise scale, so their full-table loads are fine. We deliberately did NOT
add `React.cache`/SQL-aggregation rewrites chasing microsecond gains, and the
overview already uses `Promise.all` + Suspense bands where it matters.

**Deferred (low value at current scale — revisit only if measured):**
- `React.cache` dedup of the overview's double `investors` read.
- Pushing `buildTaskSuggestions` derivations into SQL aggregation.
- Vercel 3.2: trimming `getInvestorDetail`'s 35-column RSC payload to fields
  the sheet uses (small serialization win; do if the sheet bundle matters).

### Tier 4 — the real local-first shift (staged, gate on measurement)

> Reframed from the old Tier 3. With sync sub-ms SQLite, this is a **navigation-
> latency / UX** play (eliminate the localhost SSR round-trip per click), NOT a
> DB-scaling one. Gate it on measuring real navigation latency after Tier 1
> compile fixes land — don't rewrite the data layer on spec.
The structural change. Sequenced so each stage ships independently:

1. **Lazy file tree.** Sidebar loads children on folder-expand via an action,
   instead of a full-depth eager walk in the shell. Removes the tree from the
   per-navigation path entirely.
2. **Cache + invalidate reads.** Stop blanket `force-dynamic`. Tag DB-derived
   reads and `revalidateTag` on the corresponding mutation so navigation
   doesn't re-run every query.
3. **Client-side reads over the local snapshot.** Treat the Next server as a
   thin local API/mutation layer. Reads resolve client-side against the local
   SQLite data (loaded once, kept warm), so navigation is instant and never
   blocks on SSR. This is the genuine local-first shape and the largest lift —
   partial rewrite of the data-access layer. Do it page-family by page-family
   (CRM first), behind the existing server actions as the write path.

## Verification — measured on a cold Turbopack cache against a live workspace

Server boot: 291ms. Per-request split from the dev log (next.js = framework/
compile, application-code = our render):

| Route            | Cold total | compile | Warm total | warm app-code |
|------------------|-----------:|--------:|-----------:|--------------:|
| /overview        |      3.5s  |   2.7s  |      90ms  |         88ms  |
| /crm/investors   |     620ms  |  358ms  |     245ms  |        243ms  |
| /crm/pipeline    |     509ms  |  373ms  |     104ms  |        103ms  |
| /crm/tasks       |     589ms  |  386ms  |      78ms  |         77ms  |
| /files           |     437ms  |  339ms  |      76ms  |         75ms  |

**Conclusions:**
- The reported 10s+ was **cold dev compile**. Now 2.7s for the first route
  (shell + providers + islands), ~340–390ms for each subsequent route, and
  **zero in production** (precompiled). Fixed by Tier 1 barrel optimization.
- **Warm navigation is ~75–103ms** — the full SSR round-trip with indexed,
  sub-ms DB reads. Healthy.
- **Tier 4 (client-side reads) is NOT justified by the data.** It would only
  remove the ~80ms localhost round-trip; not worth a data-layer rewrite. Gate
  closed.

**Small remaining items (optional, low priority):**
- `/crm/investors` warm render is 243ms — the only route that scales with list
  size (renders the full table server-side). If the target list gets large,
  virtualize / paginate the table or trim its RSC payload (Vercel 6.2/3.2).
- Cold `/overview` application-code is 787ms (first DB connection open + pragmas
  + `runModel` + `buildTaskSuggestions` + tree walk); 88ms warm. One-time.
- Dev log warns "Failed to find font override values for font `Cal Sans`" on
  every request — cosmetic, not perf.
