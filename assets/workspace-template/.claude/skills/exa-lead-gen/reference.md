# exa-lead-gen reference

Heavy reference detail for the `exa-lead-gen` skill: the three-param deep dive,
all 400-error / schema constraints, the ICP-research output schema, the full
enrichment-field catalog, and the prompt templates. SKILL.md points here.

---

## The Three Params (deep dive)

Each `deep_search_exa` call has three distinct params that serve different roles:

- **`objective`** (the query) — embedding-space coverage. Keywords that help Exa
  find the right pages in its index. Think of this as the search query.
- **`systemPrompt`** — the brain. Tells Exa what to do with what it finds — how to
  score, what to exclude, how many results to return, any special instructions.
- **`outputSchema`** — the structure. A JSON schema defining the exact fields and
  enrichment level you want back. Complex schemas = more latency, so warn the user
  if they want many enrichment columns.

### outputSchema constraints (400-error gotchas)

- Max 10 properties **total across all nesting levels** (e.g. 1 `companies`
  wrapper + 9 item fields = 10). Will 400 at 11+.
- Items inside arrays must be **flat objects with primitive fields only** (string,
  integer, boolean, array of strings). No nested objects inside array items — will
  400.
- Must be a valid object with `"type": "object"` at root (empty `{}`, strings,
  arrays, or missing `type` will error).
- `null` is silently ignored (no schema applied).
- Supported field types: `string`, `integer`, `boolean`, `array` (of strings). All
  return proper typed values (not stringified).

### REQUIRED on every `deep_search_exa` call — no exceptions

- `structuredOutput: true`
- `numResults: 50` — this controls how many source pages Exa crawls. Set to 50
  (matching the systemPrompt target) for best results.
- `highlightMaxCharacters: 1` — minimizes response size when using structured output.
- `type: "deep"`

**Critical: `numResults` and `systemPrompt` must align.** Set `numResults` to 50
and ask for "exactly 50 companies" in the systemPrompt. This is the sweet spot —
consistently yields ~42-49 companies per call.

Always use `type: "deep"` — `deep-reasoning` is for single complex research
questions, not bulk lead gen.

### String field rule

All string fields in any `outputSchema` MUST include a length constraint in their
description — e.g. "in 12 words or less", "under 15 words", "one sentence max".
This keeps responses punchy, reduces token waste, and produces cleaner CSV output.
Never leave a string field without a word/character limit.

---

## Step 1 — ICP-research outputSchema

Used in the single Step-1 `deep_search_exa` call (with `numResults: 10`, not 50):

```
objective: "About {company_name}, {company_name} customers"

systemPrompt: |
  Your job is to figure out the ICP of the specified company and return a structured output.
  To do so, you need to research the company's website, how they describe themselves, and who their existing customers are. From that, you can deduce what their ICP is.

outputSchema: {
  "type": "object",
  "required": ["company_description", "product_description", "existing_customers", "icp_description", "sub_verticals", "demographic_signals", "useful_enrichments"],
  "properties": {
    "company_description": {
      "type": "string",
      "description": "What the company does in 2 sentences or less"
    },
    "product_description": {
      "type": "string",
      "description": "What they sell and to whom in 2 sentences or less"
    },
    "existing_customers": {
      "type": "array",
      "description": "Known customers or case studies",
      "items": { "type": "string" }
    },
    "icp_description": {
      "type": "string",
      "description": "Concise ICP description in 12 words or less that clearly defines target companies for SDRs"
    },
    "sub_verticals": {
      "type": "array",
      "description": "10 MECE sub-verticals breaking down the ICP",
      "items": { "type": "string" }
    },
    "demographic_signals": {
      "type": "array",
      "description": "Demographic signals formatted as enrichment column AI prompts for SDR lead identification",
      "items": { "type": "string" }
    },
    "useful_enrichments": {
      "type": "array",
      "description": "Enrichment columns useful for filtering high-signal companies",
      "items": {
        "type": "string",
        "description": "e.g. 'Number of employees', 'Latest funding round', 'Hiring software engineers?'"
      }
    }
  }
}

structuredOutput: true
numResults: 10
type: "deep"
highlightMaxCharacters: 1
```

---

## Step 3 — Output schema field catalog

**Always include these core fields:**

- `company_name` (string, "in 5 words or less")
- `website` (string, "homepage URL")
- `product_description` (string, "in 12 words or less")
- `icp_fit_score` (integer, 1-10)
- `icp_fit_reasoning` (string, "compelling one-liner in 20 words or less")

**Then add enrichment fields tailored to the use case.** Use the
`useful_enrichments` from Step 1 as inspiration, but tailor to what the user
actually needs. Common enrichments:

- `industry_vertical` (string, "in 3 words or less")
- `estimated_employee_count` (string, "range like 11-50, 51-200, 201-500")
- `funding_stage` (string, "one of: Bootstrap, Seed, Series A, Series B, Series C+, Public, Unknown")
- `headquarters_location` (string, "City, Country in 4 words or less")
- `key_technologies` (array of strings, "max 4 items, each 3 words or less")
- `recent_signals` (array of strings, "max 5 items, each under 12 words, write like a presidential brief")
- `decision_maker_titles` (array of strings, "max 3 likely buyer titles, each 5 words or less")
- `potential_use_case` (string, "how they'd use the product in 12 words or less")
- `hiring_signals` (string, "relevant open roles in 10 words or less, or 'None found'")
- `competitor_overlap` (string, "known competitor products used in 10 words or less, or 'None found'")

**Every string field MUST have a word limit in its description.** No exceptions.

**Max 9 item-level fields** (the `companies` wrapper array counts as 1 property
toward the global 10-property limit). All item fields must be flat primitives — no
nested objects. More fields = more latency per call. Warn the user: "This schema
has {N} enrichment columns — each call may take 8-15 seconds. For {M} calls, total
time is roughly {estimate}."

---

## Step 4 — Subagent prompt template

For each batch, spawn a Task subagent with this prompt (fill in the variables):

```
You are a lead generation worker. Run exactly {N} exa deep searches and save results to files. Do NOT return raw company data — only report counts.

For each of these {N} micro-verticals, call mcp__exa-search__deep_search_exa:

Micro-verticals:
1. "{micro_vertical_1}"
2. "{micro_vertical_2}"
3. "{micro_vertical_3}"
4. "{micro_vertical_4}"
5. "{micro_vertical_5}"

Use these EXACT params on every call:
- objective: the micro-vertical string above
- systemPrompt: "{the full systemPrompt from the template below}"
- outputSchema: {the full outputSchema JSON from Step 3}
- structuredOutput: true
- numResults: 50
- highlightMaxCharacters: 1
- type: "deep"

Run all {N} calls IN PARALLEL.

After each call completes, write the structured output JSON to a file:
- /tmp/exa_leads_batch_{batch_number}_{call_index}.json
- Write ONLY the structured output content (the companies array/object), not the full API response

After all calls complete, report back ONLY this summary:
"Batch {batch_number}: {total_companies} companies from {successful_calls}/{total_calls} calls. Files: /tmp/exa_leads_batch_{batch_number}_*.json"

If a call fails, skip it and note it in the summary. Do not retry.
```

### SystemPrompt template (for the subagent to use in each exa call)

```
List exactly 50 companies in the final output JSON. Do not return fewer than 50.
Find companies matching this profile and return enriched structured data.
Score each company 1-10 on ICP fit for {user_company} ({product_description}).
The icp_fit_reasoning should be a specific, compelling one-liner that would convince
{user_company}'s Head of Sales to prioritize this prospect.
Do NOT include: {exclusions}.
{any_additional_instructions_from_user}
```

### Launching batches (QPS / wave guidance)

Spawn batch subagents in parallel using multiple Task tool calls in a single
message. In practice, MCP call overhead naturally staggers requests enough to stay
under Exa deep's QPS limits — 6 parallel subagents has been tested without issues.

For very large runs (10+ subagents), launch in waves of ~6 to be safe, since Exa
deep has a lower QPS limit than standard search. If you start seeing rate limit
errors, reduce wave size. After each wave completes, update the user:

> "Wave 1 complete: batches 1-6 returned {N} total companies. Launching wave 2..."

---

## MCP configuration

Exa tools come from the `exa-search` MCP server. Requires an Exa API key — get
yours at https://dashboard.exa.ai/api-keys.

```json
{
  "servers": {
    "exa-search": {
      "type": "http",
      "url": "https://mcp.exa.ai/mcp?tools=deep_search_exa",
      "headers": {
        "x-api-key": "YOUR_EXA_API_KEY"
      }
    }
  }
}
```
