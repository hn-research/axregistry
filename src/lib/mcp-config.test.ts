import { describe, it, expect } from "vitest";
import { clientForPath, parseMcpConfig } from "./mcp-config";

describe("clientForPath", () => {
  it.each([
    ["/home/u/.config/Claude/claude_desktop_config.json", "claude-desktop"],
    ["CLAUDE_DESKTOP_CONFIG.JSON", "claude-desktop"],
    ["repo/.cursor/mcp.json", "cursor"],
    ["repo/.vscode/mcp.json", "vscode"],
    ["repo/.mcp.json", "claude-code"],
    ["repo/.claude/settings.json", "claude-code"],
    ["repo/.continue/mcpServers/x.json", "continue"],
    ["cline_mcp_settings.json", "cline"],
    ["repo/kilocode/mcp.json", "kilocode"],
    ["repo/.kiro/settings/mcp.json", "kiro"],
    ["mcp_config.json", "windsurf"],
    ["home/.codeium/windsurf/mcp_config.json", "windsurf"],
    ["package.json", "unknown"],
    ["", "unknown"],
  ])("clientForPath(%j) -> %s", (path, expected) => {
    expect(clientForPath(path)).toBe(expected);
  });
});

describe("parseMcpConfig: invalid input", () => {
  it.each([
    [""],
    ["{"],
    ["[]"],
    ["null"],
    ['"text"'],
    ["{}"],
    ['{"mcpServers": {}}'],
    ['{"mcpServers": []}'],
  ])("returns [] for %j", (content) => {
    expect(parseMcpConfig(content)).toEqual([]);
  });
});

describe("parseMcpConfig: stdio servers", () => {
  const content = JSON.stringify({
    mcpServers: {
      fs: {
        command: "npx",
        args: ["-y", "pkg"],
        env: { B: "value-b", A: "super-secret" },
      },
    },
  });

  it("extracts command, args and sorted env key names", () => {
    expect(parseMcpConfig(content)).toEqual([
      {
        name: "fs",
        command: "npx",
        args: ["-y", "pkg"],
        envKeys: ["A", "B"],
        transport: "stdio",
      },
    ]);
  });

  it("never keeps env values", () => {
    const out = JSON.stringify(parseMcpConfig(content));
    expect(out).not.toContain("super-secret");
    expect(out).not.toContain("value-b");
  });

  it("leaves args undefined when absent", () => {
    const out = parseMcpConfig('{"mcpServers":{"a":{"command":"node"}}}');
    expect(out[0].args).toBeUndefined();
    expect(out[0].envKeys).toEqual([]);
  });

  it("drops non-string args", () => {
    const out = parseMcpConfig(
      '{"mcpServers":{"a":{"command":"node","args":["x",1,null,"y"]}}}',
    );
    expect(out[0].args).toEqual(["x", "y"]);
  });

  it("treats a non-object env as no keys", () => {
    const out = parseMcpConfig(
      '{"mcpServers":{"a":{"command":"node","env":["A"]}}}',
    );
    expect(out[0].envKeys).toEqual([]);
  });
});

describe("parseMcpConfig: remote servers", () => {
  it.each([
    ['{"url":"https://e.com/sse"}', "sse"],
    ['{"url":"https://e.com/mcp","type":"http"}', "http"],
    ['{"url":"https://e.com/mcp","transport":"http"}', "http"],
  ])("entry %s -> transport %s", (entry, transport) => {
    const out = parseMcpConfig(`{"mcpServers":{"r":${entry}}}`);
    expect(out).toHaveLength(1);
    expect(out[0].transport).toBe(transport);
    expect(out[0].url).toMatch(/^https:\/\/e\.com\//);
  });
});

describe("parseMcpConfig: shapes and skipping", () => {
  it("reads the VS Code servers shape", () => {
    const out = parseMcpConfig(
      '{"servers":{"s":{"command":"uvx","args":["x"]}}}',
    );
    expect(out.map((s) => s.name)).toEqual(["s"]);
  });

  it("reads both blocks, mcpServers first", () => {
    const out = parseMcpConfig(
      '{"servers":{"b":{"command":"y"}},"mcpServers":{"a":{"command":"x"}}}',
    );
    expect(out.map((s) => s.name)).toEqual(["a", "b"]);
  });

  it("skips entries with neither command nor url", () => {
    const out = parseMcpConfig(
      '{"mcpServers":{"empty":{},"ok":{"command":"node"}}}',
    );
    expect(out.map((s) => s.name)).toEqual(["ok"]);
  });

  it("skips entries that are not objects", () => {
    const out = parseMcpConfig(
      '{"mcpServers":{"a":"text","b":null,"c":[],"d":{"command":"node"}}}',
    );
    expect(out.map((s) => s.name)).toEqual(["d"]);
  });
});

describe("parseMcpConfig: JSONC", () => {
  it("ignores line and block comments", () => {
    const content = `{
      // servers
      "mcpServers": { /* inline */ "a": { "command": "node" } }
    }`;
    expect(parseMcpConfig(content).map((s) => s.name)).toEqual(["a"]);
  });

  it("does not strip the // inside a url", () => {
    const content = `{
      // comment
      "mcpServers": { "r": { "url": "https://example.com/mcp" } }
    }`;
    expect(parseMcpConfig(content)[0].url).toBe("https://example.com/mcp");
  });
});
