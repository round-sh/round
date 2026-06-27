/**
 * Minimal client for the MatCap advisor pipeline. Unlike Granola/Cal.com (plain
 * REST), MatCap only exposes an MCP endpoint, so this speaks MCP Streamable-HTTP
 * (JSON-RPC over a single POST) instead. The server is stateless — no session id,
 * no initialize handshake required — so each call is one self-contained request.
 * Mirrors lib/granola/client.ts's shape: lazy key from the environment, a helpful
 * error when missing, and typed wrappers over the read tools we actually use.
 *
 * Pull-only: we call `list_investors` (paginated) and never the write tools
 * (`create_investor`, `update_investor`, `log_touch`, …) — MatCap stays the
 * source of truth for outreach; the CRM only mirrors it.
 */

const ENDPOINT = "https://matcap.vc/mcp";
const PAGE_SIZE = 100;

/** A pipeline item as `list_investors` / `get_investor` return it. */
export type MatcapInvestor = {
  id: string; // "matcap_intro:1782" | "self_record:42"
  kind: "matcap_intro" | "self_record";
  investorName: string;
  firm: string | null;
  role: string | null;
  email: string | null;
  geography: string | null;
  source: "matcap" | "self_added" | "cold_inbound";
  status: string;
  nextActionText: string | null;
  nextActionDate: string | null;
  checkSize: string | null;
  notes: string | null;
  lastTouchAt: string | null;
  /** The advisor / network node that owns the intro (e.g. "Mat Sherman"). */
  nodeName: string | null;
};

type RpcMessage = {
  result?: unknown;
  error?: { code: number; message: string };
};

type ToolResult = {
  content?: Array<{ type: string; text?: string }>;
  isError?: boolean;
};

type ListInvestorsResult = { items: MatcapInvestor[]; total: number };

export function hasMatcapKey(): boolean {
  return Boolean(process.env.MATCAP_API_KEY?.trim());
}

function apiKey(): string {
  const key = process.env.MATCAP_API_KEY?.trim();
  if (!key) {
    throw new Error(
      "MATCAP_API_KEY is not set. Add it to .env.local (the round CLI loads it) " +
        "or `export MATCAP_API_KEY=...`. Find your token in the MatCap dashboard.",
    );
  }
  return key;
}

/**
 * Parse a JSON-RPC response that may arrive as a plain JSON body OR as an SSE
 * stream (`event: message` / `data: {…}` frames). Returns the first frame that
 * carries a result or error, skipping any keepalive frames.
 */
function parseRpcResponse(text: string): RpcMessage {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("MatCap MCP returned an empty response.");

  if (trimmed.startsWith("{")) {
    try {
      return JSON.parse(trimmed) as RpcMessage;
    } catch {
      /* fall through to SSE framing */
    }
  }

  for (const frame of trimmed.split(/\n\n+/)) {
    const data = frame
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trimStart())
      .join("");
    if (!data) continue;
    try {
      const msg = JSON.parse(data) as RpcMessage;
      if (msg.result !== undefined || msg.error !== undefined) return msg;
    } catch {
      /* non-JSON keepalive frame — skip */
    }
  }
  throw new Error("MatCap MCP returned an unparseable response.");
}

/** One JSON-RPC call against the MCP endpoint. Retries once with backoff on 429. */
async function rpc<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey()}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    if (res.status === 429 && attempt === 0) {
      const retryAfter = Number(res.headers.get("retry-after")) || 2;
      await new Promise((r) => setTimeout(r, retryAfter * 1000));
      continue;
    }
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`MatCap MCP ${res.status} on ${method}: ${body.slice(0, 300) || res.statusText}`);
    }
    const msg = parseRpcResponse(await res.text());
    if (msg.error) throw new Error(`MatCap MCP error ${msg.error.code}: ${msg.error.message}`);
    return msg.result as T;
  }
}

/** Call an MCP tool and parse its JSON text payload (tools return `content[].text`). */
async function callTool<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const result = await rpc<ToolResult>("tools/call", { name, arguments: args });
  const text = result.content?.find((c) => c.type === "text")?.text;
  if (result.isError) throw new Error(`MatCap tool ${name} failed: ${text ?? "unknown error"}`);
  if (!text) throw new Error(`MatCap tool ${name} returned no text content.`);
  return JSON.parse(text) as T;
}

/**
 * The founder's full MatCap pipeline (advisor intros + any self-added records),
 * paginating internally via limit/offset. Archived items are excluded — they're
 * not actionable. The list carries everything we need (contact, status, last
 * touch), so no per-item detail fetch is required, unlike the Granola sync.
 */
export async function listMatcapInvestors(): Promise<MatcapInvestor[]> {
  const all: MatcapInvestor[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const page = await callTool<ListInvestorsResult>("list_investors", {
      limit: PAGE_SIZE,
      offset,
      includeArchived: false,
    });
    const items = page.items ?? [];
    all.push(...items);
    if (items.length < PAGE_SIZE || all.length >= (page.total ?? all.length)) break;
  }
  return all;
}
