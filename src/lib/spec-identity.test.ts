import { describe, it, expect } from "vitest";
import { cmdId } from "./identity";
import type { McpSpec } from "./mcp-config";
import { specToCanonicalId } from "./spec-identity";

const stdio = (command: string, args: string[] = []): McpSpec => ({
  name: "test",
  command,
  args,
  envKeys: [],
  transport: "stdio",
});

describe("specToCanonicalId: npm launchers", () => {
  it.each([
    ["npx", ["-y", "@modelcontextprotocol/server-fetch"], "npm:@modelcontextprotocol/server-fetch"],
    ["npx", ["-y", "some-pkg"], "npm:some-pkg"],
    ["npx", ["-y", "some-pkg@1.2.3"], "npm:some-pkg"],
    ["npx", ["-y", "@scope/pkg@latest"], "npm:@scope/pkg"],
    ["npx", ["--yes", "--", "pkg"], "npm:pkg"],
    ["npm", ["exec", "pkg"], "npm:pkg"],
    ["/usr/local/bin/npx", ["pkg"], "npm:pkg"],
  ])("%s %j -> %s", (command, args, expected) => {
    expect(specToCanonicalId(stdio(command, args))).toEqual({
      id: expected,
      kind: "npm",
    });
  });

  it("falls back to a cmd id when npx has no package", () => {
    expect(specToCanonicalId(stdio("npx", ["-y"])).kind).toBe("cmd");
  });
});

describe("specToCanonicalId: python launchers", () => {
  it.each([
    ["uvx", ["mcp-server-git"], "pypi:mcp-server-git"],
    ["uvx", ["Mcp-Server-Git@1.0"], "pypi:mcp-server-git"],
    ["uv", ["tool", "run", "mcp-server-time"], "pypi:mcp-server-time"],
    ["pipx", ["run", "mcp-server-git"], "pypi:mcp-server-git"],
    ["python", ["-m", "mcp_server_git"], "pypi:mcp_server_git"],
    ["python3", ["-m", "pkg.sub.mod"], "pypi:pkg"],
  ])("%s %j -> %s", (command, args, expected) => {
    expect(specToCanonicalId(stdio(command, args))).toEqual({
      id: expected,
      kind: "pypi",
    });
  });

  it.each([
    ["python", ["server.py"]],
    ["python", ["-m"]],
    ["pipx", ["install", "thing"]],
  ])("%s %j falls back to a cmd id", (command, args) => {
    expect(specToCanonicalId(stdio(command, args)).kind).toBe("cmd");
  });
});

describe("specToCanonicalId: container launchers", () => {
  it.each([
    ["docker", ["run", "-i", "--rm", "mcp/fetch"], "oci:mcp/fetch"],
    ["docker", ["run", "-i", "-e", "API_KEY", "ghcr.io/org/img:1.0"], "oci:ghcr.io/org/img"],
    ["podman", ["run", "--rm", "-v", "/a:/b", "img:tag"], "oci:img"],
  ])("%s %j -> %s", (command, args, expected) => {
    expect(specToCanonicalId(stdio(command, args))).toEqual({
      id: expected,
      kind: "oci",
    });
  });

  it("falls back to a cmd id when no image is given", () => {
    expect(specToCanonicalId(stdio("docker", ["run"])).kind).toBe("cmd");
  });
});

describe("specToCanonicalId: remote and fallback", () => {
  it("maps a url to its origin", () => {
    const spec: McpSpec = {
      name: "remote",
      url: "https://example.com/mcp",
      envKeys: [],
      transport: "http",
    };
    expect(specToCanonicalId(spec)).toEqual({
      id: "remote:https://example.com",
      kind: "remote",
    });
  });

  it("falls back to a cmd id for an invalid url", () => {
    const spec: McpSpec = {
      name: "bad",
      url: "not a url",
      envKeys: [],
      transport: "sse",
    };
    expect(specToCanonicalId(spec).kind).toBe("cmd");
  });

  it("hashes unknown commands, including env key names", () => {
    const spec: McpSpec = { ...stdio("node", ["server.js"]), envKeys: ["API_KEY"] };
    expect(specToCanonicalId(spec)).toEqual(
      cmdId("node", ["server.js"], ["API_KEY"]),
    );
  });

  it("uses the entry name when there is no command or url", () => {
    const spec: McpSpec = { name: "foo", envKeys: [], transport: "stdio" };
    expect(specToCanonicalId(spec)).toEqual(cmdId("foo", [], []));
  });
});
