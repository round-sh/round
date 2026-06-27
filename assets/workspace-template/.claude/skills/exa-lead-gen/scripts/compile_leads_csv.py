#!/usr/bin/env python3
"""Compile Exa lead-gen batch JSON files into a deduplicated, scored CSV.

The main agent runs this AFTER all batch subagents finish. The main agent never
reads the raw /tmp JSON itself — only this script does. Edit the CONFIG block to
match the outputSchema you designed in Step 3, then run the script unchanged.
"""

import json, csv, glob, os, re
from datetime import date
from pathlib import Path

# ── CONFIG ── edit only this block to match your run ─────────────────────────
OUTPUT_FILE = f"{{target_company}}_leads_{date.today().isoformat()}.csv"
# Column names, in CSV order, matching your outputSchema item field names:
COLUMNS = [
    "company_name",
    "website",
    "product_description",
    "icp_fit_score",
    "icp_fit_reasoning",
    # ...add the enrichment fields you defined in Step 3...
]
# Which of the above columns hold arrays (joined with " | "):
ARRAY_COLUMNS = [
    # "key_technologies",
    # "recent_signals",
    # "decision_maker_titles",
]
# ─────────────────────────────────────────────────────────────────────────────

# Read all batch files (handle different response shapes).
companies = []
for f in sorted(glob.glob("/tmp/exa_leads_batch_*.json")):
    try:
        data = json.loads(Path(f).read_text())
        if isinstance(data, dict):
            if "companies" in data:
                companies.extend(data["companies"])
            elif "output" in data and isinstance(data["output"], dict):
                companies.extend(data["output"].get("companies", []))
            elif "output" in data and isinstance(data["output"], str):
                parsed = json.loads(data["output"])
                companies.extend(parsed.get("companies", []))
        elif isinstance(data, list):
            companies.extend(data)
    except (json.JSONDecodeError, KeyError, TypeError) as e:
        print(f"Warning: skipping {f}: {e}")


# Deduplicate by normalized company name (case-insensitive, suffix-stripped).
def normalize(name):
    name = re.sub(r'\b(Inc|Ltd|LLC|Corp|Co|GmbH|AG|SA|SAS|BV|Pty)\.?\b', '', name, flags=re.IGNORECASE)
    return re.sub(r'\s+', ' ', name).strip().lower()


seen = {}
for c in companies:
    name = c.get("company_name", "")
    key = normalize(name)
    if key in seen:
        if c.get("icp_fit_score", 0) > seen[key].get("icp_fit_score", 0):
            seen[key] = c
    else:
        seen[key] = c

# Sort by icp_fit_score descending.
deduped = sorted(seen.values(), key=lambda x: x.get("icp_fit_score", 0), reverse=True)

# Write CSV (csv.writer handles quoting/escaping).
with open(OUTPUT_FILE, "w", newline="") as f:
    writer = csv.writer(f)
    writer.writerow(COLUMNS)
    for c in deduped:
        row = []
        for col in COLUMNS:
            val = c.get(col, "")
            if col in ARRAY_COLUMNS and isinstance(val, list):
                val = " | ".join(str(v) for v in val)
            elif val is None:
                val = ""
            row.append(str(val))
        writer.writerow(row)

# Print stats.
scores = [c.get("icp_fit_score", 0) for c in deduped]
high = sum(1 for s in scores if s >= 8)
med = sum(1 for s in scores if 5 <= s < 8)
low = sum(1 for s in scores if s < 5)
print(f"Wrote {len(deduped)} leads to {OUTPUT_FILE}")
print(f"Deduplicated {len(companies) - len(deduped)} duplicates from {len(companies)} total")
print(f"ICP scores: 8-10: {high} | 5-7: {med} | 1-4: {low}")

# Cleanup batch files.
for f in glob.glob("/tmp/exa_leads_batch_*.json"):
    os.remove(f)
