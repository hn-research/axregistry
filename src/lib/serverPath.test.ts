import { describe, it, expect } from "vitest";
import { idToHref, idToParts, partsToId } from "./serverPath";

describe("idToParts", () => {
  it.each([
    ["npm:left-pad", ["npm", "left-pad"]],
    ["npm:@scope/pkg", ["npm", "%40scope", "pkg"]],
    ["repo:github.com/owner/name", ["repo", "github.com", "owner", "name"]],
    ["repo:github.com/o/n#packages/server", ["repo", "github.com", "o", "n%23packages", "server"]],
    ["cmd:sha256:abc", ["cmd", "sha256%3Aabc"]],
    ["plain id", ["plain%20id"]],
  ])("idToParts(%j)", (id, expected) => {
    expect(idToParts(id)).toEqual(expected);
  });
});

describe("idToHref", () => {
  it.each([
    ["npm:left-pad", "/server/npm/left-pad"],
    ["repo:github.com/owner/name", "/server/repo/github.com/owner/name"],
    ["pypi:mcp-server-git", "/server/pypi/mcp-server-git"],
  ])("idToHref(%j) -> %s", (id, expected) => {
    expect(idToHref(id)).toBe(expected);
  });
});

describe("partsToId", () => {
  it.each([
    [["npm", "left-pad"], "npm:left-pad"],
    [["npm", "%40scope", "pkg"], "npm:@scope/pkg"],
    [["repo", "github.com", "o", "n%23sub", "x"], "repo:github.com/o/n#sub/x"],
  ])("partsToId(%j) -> %s", (parts, expected) => {
    expect(partsToId(parts)).toBe(expected);
  });

  it.each([[[]], [["bogus", "x"]], [["Npm", "x"]]])(
    "returns null for %j",
    (parts) => {
      expect(partsToId(parts)).toBeNull();
    },
  );
});

describe("idToParts and partsToId round trip", () => {
  it.each([
    ["npm:left-pad"],
    ["npm:@scope/pkg"],
    ["repo:github.com/owner/name"],
    ["repo:github.com/o/n#packages/server"],
    ["oci:ghcr.io/org/img"],
    ["pypi:mcp-server-git"],
    ["remote:https://example.com"],
    ["cmd:sha256:abc123"],
  ])("%s", (id) => {
    expect(partsToId(idToParts(id))).toBe(id);
  });
});
