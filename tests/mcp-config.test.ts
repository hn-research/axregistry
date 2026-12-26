import assert from "node:assert/strict";
import test from "node:test";
import { clientForPath, parseMcpConfig } from "../src/lib/mcp-config";
import { scanRepo } from "../src/lib/scan";
import { specToCanonicalId } from "../src/lib/spec-identity";

test("Zed accepts both launcher shapes and keeps only environment key names", () => {
  const config = {
    context_servers: {
      nested: { command: { path: "npx", args: ["-y", "demo"], env: { Z: "private", A: "private" } } },
      flat: { command: "uvx", args: ["demo"], env: { HOME_DIR: "private" } },
      remote: { url: "https://example.org/sse", headers: { Authorization: "private" } },
      malformed: { command: { path: false } },
    },
  };
  assert.deepEqual(parseMcpConfig(JSON.stringify(config)), [
    { name: "nested", command: "npx", args: ["-y", "demo"], envKeys: ["A", "Z"], transport: "stdio" },
    { name: "flat", command: "uvx", args: ["demo"], envKeys: ["HOME_DIR"], transport: "stdio" },
    { name: "remote", url: "https://example.org/sse", envKeys: [], transport: "sse" },
  ]);
});

test("OpenCode splits argv and drops environment values and request headers", () => {
  const config = {
    mcp: {
      local: { type: "local", command: ["npx", "-y", "demo"], environment: { DEMO: "private" } },
      remote: { type: "remote", url: "https://example.org/mcp", headers: { Authorization: "private" } },
      empty: { type: "local", command: [] },
      invalid: { command: [null, "demo"] },
      disabled: { enabled: false },
    },
  };
  assert.deepEqual(parseMcpConfig(JSON.stringify(config)), [
    { name: "local", command: "npx", args: ["-y", "demo"], envKeys: ["DEMO"], transport: "stdio" },
    { name: "remote", url: "https://example.org/mcp", envKeys: [], transport: "http" },
  ]);
});

test("local launch paths never become public package names", () => {
  const config = {
    context_servers: {
      personal: { command: { path: "npx", args: ["-y", "/Users/example/mcp"] } },
      python: { command: "uvx", args: ["../tools/demo"] },
    },
    mcp: {
      local: { command: ["npx", "./private/tool"] },
      context: { command: ["docker", "run", "/home/demo/folder"] },
      windows: { command: ["npm", "exec", "C:\\workspace\\tool"] },
      published: { command: ["npx", "-y", "@example/mcp@1.2.3"] },
      dist: { command: ["uvx", "example-mcp@latest"] },
    },
  };
  const ids = parseMcpConfig(JSON.stringify(config)).map(s => specToCanonicalId(s).id);
  assert.equal(ids.length, 7);
  for (const id of ids.slice(0, 5)) assert.match(id, /^cmd:sha256:[a-f0-9]{64}$/);
  assert.deepEqual(ids.slice(5), ["npm:@example/mcp", "pypi:example-mcp"]);
});

test("local archives, scripts and Podman transports use hashed IDs", () => {
  const mcp = {
    archive: { command: ["podman", "run", "--rm", "oci-archive:/home/example/mcp.tar"] },
    directory: { command: ["podman", "run", "dir:private/server"] },
    tarball: { command: ["npx", "company-tools.tgz"] },
    script: { command: ["pipx", "run", "company-internal.py"] },
    registry: { command: ["docker", "run", "registry.example.org:5000/org/demo:1"] },
  };
  const ids = parseMcpConfig(JSON.stringify({ mcp })).map(s => specToCanonicalId(s).id);
  assert.equal(ids.length, 5);
  for (const id of ids.slice(0, 4)) assert.match(id, /^cmd:sha256:[a-f0-9]{64}$/);
  assert.equal(ids[4], "oci:registry.example.org:5000/org/demo");
});

test("launcher options never turn their operands into server IDs", () => {
  const mcp = {
    env: { command: ["docker", "run", "--rm", "-it", "--env-file", "private/config.env", "ghcr.io/example/server:123"] },
    cid: { command: ["podman", "run", "--cidfile", "state/process.pid", "org/mcp:1"] },
    npm: { command: ["npx", "--userconfig", "user.npmrc", "--yes", "demo"] },
    python: { command: ["uvx", "--directory", "admin", "--from", "example-mcp", "demo"] },
    exec: { command: ["npm", "exec", "--", "demo"] },
    unknown: { command: ["docker", "run", "--unknown", "some/path", "example"] },
    ambiguous: { command: ["npx", "--unknown", "private", "demo"] },
  };
  const ids = parseMcpConfig(JSON.stringify({ mcp })).map(s => specToCanonicalId(s).id);
  assert.deepEqual(ids.slice(0, 5), [
    "oci:ghcr.io/example/server", "oci:org/mcp", "npm:demo", "pypi:example-mcp", "npm:demo",
  ]);
  assert.equal(ids.length, 7);
  for (const id of ids.slice(5)) assert.match(id, /^cmd:sha256:[a-f0-9]{64}$/);
});

const clientPaths = [
  [".zed/settings.json", "zed"], [".config/zed/settings.json", "zed"],
  ["opencode.json", "opencode"], ["opencode.jsonc", "opencode"],
  [".roo/mcp.json", "roo"], [".roo/settings.json", "roo"],
  [".amazonq/mcp.json", "amazonq"], [".aws/amazonq/mcp.json", "amazonq"],
] as const;

test("client paths distinguish Zed, OpenCode, Roo and Amazon Q from unrelated settings", () => {
  for (const [file, client] of [
    ...clientPaths, ["project/opencode.jsonc", "opencode"],
    ["unrelated/settings.json", "unknown"], ["not-opencode.json", "unknown"],
    [".vscode/mcp.json", "vscode"], [".cursor/mcp.json", "cursor"],
  ]) assert.equal(clientForPath(file), client, file);
});

test("JSONC keeps quoted comment markers and allows trailing commas in both formats", () => {
  const [zed] = parseMcpConfig('{"context_servers":{"demo":{"command":"uvx","args":["/**/","//"],},},}');
  assert.deepEqual(zed?.args, ["/**/", "//"]);
  const [opencode] = parseMcpConfig(String.raw`
    { // A project config
      "mcp": { "demo": { "command": ["node", "a\"//b", "/*keep*/",], /* ignored */ }, },
    }
  `);
  assert.deepEqual(opencode?.args, ['a"//b', "/*keep*/"]);
  assert.deepEqual(parseMcpConfig('{"mcp":{} /* unfinished'), []);
});

test("the repo scanner probes the client config paths without needing a live repository", async (t) => {
  const paths = new Set<string>();
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input);
    if (url.hostname === "api.github.com") return Response.json({ default_branch: "main" });
    paths.add(url.pathname.replace("/demo/project/main/", ""));
    return new Response(null, { status: 404 });
  });
  const report = await scanRepo("demo", "project");
  assert.equal(report.serverCount, 0);
  for (const [path, client] of clientPaths) {
    assert.ok(paths.has(path), path);
    assert.equal(clientForPath(path), client);
  }
});

test("mcpServers and VS Code servers still parse alongside the new formats", () => {
  const config = {
    mcpServers: { one: { command: "node" } },
    servers: { two: { type: "http", url: "https://example.org/mcp" } },
    context_servers: { three: { command: "uvx" } },
    mcp: { four: { command: ["node", "demo"] } },
  };
  assert.deepEqual(parseMcpConfig(JSON.stringify(config)).map(s => s.name), ["one", "two", "three", "four"]);
  assert.deepEqual(parseMcpConfig('{"context_servers":null,"mcp":[]}'), []);
});
