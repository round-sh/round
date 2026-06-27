import { ws } from "./paths";
import { readWorkspaceJson } from "./read-json";

/**
 * Reader for the workspace `.mcp.json` (project-scope MCP servers for the local
 * Claude Code agent). Written at scaffold time (see templates.mcpJson) but may be
 * missing/hand-edited, so this is best-effort: any failure yields an empty list.
 */

/** Names of the MCP servers registered in the workspace `.mcp.json` (e.g. "granola"). */
export function readMcpServerNames(): string[] {
  const config = readWorkspaceJson<{ mcpServers?: Record<string, unknown> }>(ws.mcp, {});
  return config.mcpServers ? Object.keys(config.mcpServers) : [];
}

/** Whether a named MCP server is registered in the workspace. */
export function hasMcpServer(name: string): boolean {
  return readMcpServerNames().includes(name);
}
