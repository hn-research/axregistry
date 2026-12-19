import { describe, it, expect } from "vitest";
import {
  KIND_PRECEDENCE,
  type CanonicalId,
  type ServerKind,
  cmdId,
  moreAuthoritative,
  npmId,
  ociId,
  parseKind,
  pypiId,
  remoteId,
  repoId,
} from "./identity";

describe("npmId", () => {
  it.each([
    ["left-pad", "npm:left-pad"],
    ["@scope/pkg", "npm:@scope/pkg"],
    ["  spaced-name  ", "npm:spaced-name"],
  ])("npmId(%j) -> %s", (input, expected) => {
    expect(npmId(input)).toEqual({ id: expected, kind: "npm" });
  });
});

describe("pypiId", () => {
  it.each([
    ["mcp-server-git", "pypi:mcp-server-git"],
    ["Mcp-Server-Git", "pypi:mcp-server-git"],
    ["  UVX-Tool  ", "pypi:uvx-tool"],
  ])("pypiId(%j) -> %s", (input, expected) => {
    expect(pypiId(input)).toEqual({ id: expected, kind: "pypi" });
  });
});

describe("ociId", () => {
  it.each([
    ["ghcr.io/org/img:1.2.3", "oci:ghcr.io/org/img"],
    ["ghcr.io/org/img", "oci:ghcr.io/org/img"],
    ["mcp/fetch:latest", "oci:mcp/fetch"],
    ["localhost:5000/img", "oci:localhost:5000/img"],
    ["localhost:5000/img:1.0", "oci:localhost:5000/img"],
  ])("ociId(%j) -> %s", (input, expected) => {
    expect(ociId(input)).toEqual({ id: expected, kind: "oci" });
  });
});

describe("repoId", () => {
  it.each([
    ["https://github.com/owner/name", "repo:github.com/owner/name"],
    ["https://github.com/owner/name.git", "repo:github.com/owner/name"],
    ["git+https://github.com/owner/name.git", "repo:github.com/owner/name"],
    ["git://github.com/owner/name.git", "repo:github.com/owner/name"],
    ["git@github.com:owner/name.git", "repo:github.com/owner/name"],
    ["github.com/owner/name", "repo:github.com/owner/name"],
    ["HTTPS://GitHub.com/Owner/Name", "repo:github.com/Owner/Name"],
    ["https://github.com/owner/name/tree/main", "repo:github.com/owner/name"],
    ["  https://github.com/owner/name  ", "repo:github.com/owner/name"],
  ])("normalizes %j -> %s", (input, expected) => {
    expect(repoId(input)).toEqual({ id: expected, kind: "repo" });
  });

  it.each([
    ["packages/server", "repo:github.com/o/n#packages/server"],
    ["/packages/server", "repo:github.com/o/n#packages/server"],
  ])("appends subpath %j", (subpath, expected) => {
    expect(repoId("https://github.com/o/n", subpath)?.id).toBe(expected);
  });

  it("ignores an empty subpath", () => {
    expect(repoId("https://github.com/o/n", "")?.id).toBe("repo:github.com/o/n");
  });

  it.each([
    [""],
    ["   "],
    ["https://github.com/owner"],
    ["https://github.com/"],
    ["not a url"],
  ])("returns undefined for %j", (input) => {
    expect(repoId(input)).toBeUndefined();
  });
});

describe("remoteId", () => {
  it.each([
    ["https://example.com/mcp", "remote:https://example.com"],
    ["https://Example.com:8443/a/b", "remote:https://example.com:8443"],
    ["https://example.com:443/x", "remote:https://example.com"],
    ["http://localhost:3000/sse", "remote:http://localhost:3000"],
  ])("remoteId(%j) -> %s", (input, expected) => {
    expect(remoteId(input)).toEqual({ id: expected, kind: "remote" });
  });

  it("returns undefined for an invalid URL", () => {
    expect(remoteId("not a url")).toBeUndefined();
  });
});

describe("cmdId", () => {
  it("returns a sha256 cmd id", () => {
    const r = cmdId("node", ["server.js"]);
    expect(r.kind).toBe("cmd");
    expect(r.id).toMatch(/^cmd:sha256:[0-9a-f]{64}$/);
  });

  it("is deterministic", () => {
    expect(cmdId("node", ["a.js"], ["KEY"])).toEqual(
      cmdId("node", ["a.js"], ["KEY"]),
    );
  });

  it("ignores absolute path prefixes", () => {
    expect(cmdId("/usr/local/bin/node", ["/home/me/server.js"]).id).toBe(
      cmdId("node", ["server.js"]).id,
    );
  });

  it("collapses a leading ./", () => {
    expect(cmdId("node", ["./server.js"]).id).toBe(
      cmdId("node", ["server.js"]).id,
    );
  });

  it("ignores env key order, duplicates and whitespace", () => {
    expect(cmdId("node", [], ["B", "A"]).id).toBe(
      cmdId("node", [], ["A", "B", "A", " B"]).id,
    );
  });

  it("changes when args differ", () => {
    expect(cmdId("node", ["a.js"]).id).not.toBe(cmdId("node", ["b.js"]).id);
  });

  it("changes when env key names differ", () => {
    expect(cmdId("node", [], ["A"]).id).not.toBe(cmdId("node", [], ["B"]).id);
  });
});

describe("moreAuthoritative", () => {
  const make = (kind: ServerKind): CanonicalId => ({ id: `${kind}:x`, kind });

  it.each(
    KIND_PRECEDENCE.slice(0, -1).map((kind, i) => [kind, KIND_PRECEDENCE[i + 1]]),
  )("%s beats %s in either order", (higher, lower) => {
    const a = make(higher as ServerKind);
    const b = make(lower as ServerKind);
    expect(moreAuthoritative(a, b)).toBe(a);
    expect(moreAuthoritative(b, a)).toBe(a);
  });

  it("returns the first argument when kinds are equal", () => {
    const a = make("repo");
    const b = { id: "repo:other", kind: "repo" as const };
    expect(moreAuthoritative(a, b)).toBe(a);
  });
});

describe("parseKind", () => {
  it.each([
    ["npm:left-pad", "npm"],
    ["oci:ghcr.io/org/img", "oci"],
    ["pypi:mcp-server-git", "pypi"],
    ["repo:github.com/o/n", "repo"],
    ["remote:https://example.com", "remote"],
    ["cmd:sha256:abc", "cmd"],
  ])("parseKind(%j) -> %s", (input, expected) => {
    expect(parseKind(input)).toBe(expected);
  });

  it.each([["unknown:foo"], ["foo"], [""]])(
    "returns undefined for %j",
    (input) => {
      expect(parseKind(input)).toBeUndefined();
    },
  );
});
