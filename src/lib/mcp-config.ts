/**
 * Parse a committed MCP client config into normalized server specs
 * (demand-side discovery). Normalize each client's launcher before
 * extracting server identities.
 *
 * Privacy (§10, extended to public data): we keep env KEY NAMES only — never
 * the values — and never the raw config beyond what's needed to identify the
 * server. We are not a secret scraper.
 */

export interface McpSpec {
  name: string;
  command?: string;
  args?: string[];
  /** Sorted, de-duplicated env key names. Values are intentionally dropped. */
  envKeys: string[];
  url?: string;
  transport: "stdio" | "http" | "sse";
}

/** Map a config file path to the client/host that owns that shape. */
export function clientForPath(path: string): string {
  const p = path.toLowerCase().replaceAll("\\", "/");
  if (/(^|\/)\.?zed\/settings\.json$/.test(p)) return "zed";
  if (/(^|\/)opencode\.jsonc?$/.test(p)) return "opencode";
  if (/(^|\/)\.roo\/(mcp|settings)\.json$/.test(p)) return "roo";
  if (/(^|\/)(\.amazonq|\.aws\/amazonq)\/mcp\.json$/.test(p)) return "amazonq";
  if (p.includes("claude_desktop_config")) return "claude-desktop";
  if (p.includes(".cursor/")) return "cursor";
  if (p.includes(".vscode/")) return "vscode";
  if (p.endsWith(".mcp.json") || p.includes(".claude/")) return "claude-code";
  if (p.includes(".continue/")) return "continue";
  if (p.includes("cline")) return "cline";
  if (p.includes("kilocode")) return "kilocode";
  if (p.includes(".kiro/")) return "kiro";
  if (p.endsWith("mcp_config.json") || p.includes("windsurf") || p.includes(".codeium/"))
    return "windsurf";
  return "unknown";
}

/** Remove JSONC comments and trailing commas only outside quoted values. */
function parseJsonc(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // Zed, OpenCode and VS Code also accept JSONC.
  }
  const out: string[] = [];
  let quoted = false;
  let comma = -1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      out.push(c);
      if (c === "\\") out.push(text[++i]);
      else if (c === '"') quoted = false;
      continue;
    }
    if (c === "/" && text[i + 1] === "/") {
      while (i + 1 < text.length && !/[\r\n]/.test(text[i + 1])) i++;
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) return undefined;
      i = end + 1;
      out.push(" ");
      continue;
    }
    if (c === '"') quoted = true;
    if (comma >= 0 && (c === "}" || c === "]")) out[comma] = "";
    if (!/\s/.test(c)) comma = c === "," ? out.length : -1;
    out.push(c);
  }
  try {
    return JSON.parse(out.join(""));
  } catch {
    return undefined;
  }
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function specFromEntry(name: string, v: Record<string, unknown>): McpSpec | undefined {
  const url = typeof v["url"] === "string" ? v["url"] : undefined;
  const command = typeof v["command"] === "string" ? v["command"] : undefined;
  if (!url && !command) return undefined;

  const args = Array.isArray(v["args"])
    ? v["args"].filter((a): a is string => typeof a === "string")
    : undefined;
  const envKeys = isObj(v["env"])
    ? [...new Set(Object.keys(v["env"]))].sort()
    : [];

  const transport: McpSpec["transport"] = url
    ? v["type"] === "http" || v["transport"] === "http"
      ? "http"
      : "sse"
    : "stdio";

  const spec: McpSpec = { name, envKeys, transport };
  if (command) spec.command = command;
  if (args) spec.args = args;
  if (url) spec.url = url;
  return spec;
}

function normalizeLauncher(block: string, entry: Record<string, unknown>): Record<string, unknown> {
  const command = entry.command;
  if (block === "context_servers" && isObj(command)) {
    return {
      ...entry,
      command: command.path,
      args: command.args ?? entry.args,
      env: command.env ?? entry.env,
    };
  }
  if (block === "mcp") {
    return {
      ...entry,
      command: Array.isArray(command) ? command[0] : command,
      args: Array.isArray(command) ? command.slice(1) : entry.args,
      env: entry.environment ?? entry.env,
      type: entry.type === "remote" ? "http" : entry.type,
    };
  }
  return entry;
}

/**
 * Extract specs from raw config content:
 *   { "mcpServers": { name: {...} } }   (Claude*, Cursor, Continue)
 *   { "servers":    { name: {...} } }   (VS Code .vscode/mcp.json)
 *   { "context_servers": { name: {...} } } (Zed)
 *   { "mcp": { name: {...} } } (OpenCode)
 */
export function parseMcpConfig(content: string): McpSpec[] {
  const root = parseJsonc(content);
  if (!isObj(root)) return [];

  const out: McpSpec[] = [];
  for (const key of ["mcpServers", "servers", "context_servers", "mcp"]) {
    const block = root[key];
    if (!isObj(block)) continue;
    for (const [name, value] of Object.entries(block)) {
      if (!isObj(value)) continue;
      const spec = specFromEntry(name, normalizeLauncher(key, value));
      if (spec) out.push(spec);
    }
  }
  return out;
}
