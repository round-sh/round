/**
 * Regenerate every investor's markdown mirror from the current DB rows.
 *
 * Usage:
 *   ROUND_WORKSPACE=... pnpm exec tsx --env-file=.env.local scripts/workspace/remirror-investors.ts
 *
 * Useful after direct DB edits (bulk imports, backfills) that bypass the
 * proposals layer, which normally owns markdown syncing. Thin wrapper over
 * remirrorAllInvestors (lib/markdown/sync.ts) — the same helper `round refresh`
 * uses, so there's one implementation.
 */

import { remirrorAllInvestors } from "../../lib/markdown/sync";

const { written, total } = remirrorAllInvestors();
console.log(`Mirrored ${written}/${total} investor profiles.`);
