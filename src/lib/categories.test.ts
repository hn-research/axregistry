import { describe, it, expect, vi } from "vitest";
import { browseCatalog } from "@/lib/insights";
import {
  CATEGORIES,
  categorize,
  getCategory,
  getCategoryLeaderboards,
} from "./categories";

vi.mock("@/lib/insights", () => ({ browseCatalog: vi.fn() }));
vi.mock("@/lib/cache", () => ({ cached: <T>(fn: T) => fn }));

const item = (displayName: string, description: string | null = null) => ({
  id: displayName,
  displayName,
  description,
});

const serveItems = (...items: ReturnType<typeof item>[]) =>
  vi.mocked(browseCatalog).mockResolvedValue({ items } as never);

describe("categorize", () => {
  it.each([
    ["github-mcp", "GitHub API access", "version-control"],
    ["pgvector", "Postgres vector database", "ai-ml"],
    ["sqlite-mcp", "Query SQLite databases", "database"],
    ["playwright", "Browser automation", "browser-automation"],
    ["brave-search", "Web search with Brave", "search"],
    ["filesystem", "Local files", "filesystem"],
    ["tool", "Access your file system", "filesystem"],
    ["slack", "Slack messaging", "communication"],
    ["kubernetes", "Manage clusters", "cloud-devops"],
    ["fly.io deploy", null, "cloud-devops"],
    ["notion", "Notion pages", "productivity"],
    ["sentry", "Error monitoring", "monitoring"],
    ["stripe", "Payments", "payments-commerce"],
    ["weather", "Forecasts", "maps-weather"],
  ])("categorize(%j, %j) -> %s", (name, description, expected) => {
    expect(categorize(name, description)).toBe(expected);
  });

  it("is case-insensitive", () => {
    expect(categorize("GITHUB", "")).toBe("version-control");
  });

  it("picks the first matching category", () => {
    expect(categorize("db", "Postgres vector database")).toBe("ai-ml");
  });

  it.each([
    ["random-tool", null],
    ["x", ""],
    ["githubber", null],
    ["flyxio", null],
  ])("categorize(%j, %j) -> other", (name, description) => {
    expect(categorize(name, description)).toBe("other");
  });
});

describe("CATEGORIES", () => {
  it("has unique slugs and no reserved 'other' slug", () => {
    const slugs = CATEGORIES.map((c) => c.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(slugs).not.toContain("other");
  });

  it("has a label, blurb and lowercase keywords for each category", () => {
    for (const c of CATEGORIES) {
      expect(c.label).not.toBe("");
      expect(c.blurb).not.toBe("");
      expect(c.keywords.length).toBeGreaterThan(0);
      for (const kw of c.keywords) expect(kw).toBe(kw.toLowerCase());
    }
  });
});

describe("getCategoryLeaderboards", () => {
  it("groups servers, keeps their order and drops empty groups", async () => {
    serveItems(item("random-tool"), item("github-mcp"), item("gitlab-mcp"));
    const groups = await getCategoryLeaderboards();
    expect(groups.map((g) => g.slug)).toEqual(["version-control", "other"]);
    expect(groups[0].total).toBe(2);
    expect(groups[0].servers.map((s) => s.displayName)).toEqual([
      "github-mcp",
      "gitlab-mcp",
    ]);
  });

  it("asks for the catalog ranked by observed adoption", async () => {
    serveItems();
    await getCategoryLeaderboards();
    expect(browseCatalog).toHaveBeenCalledWith({
      sort: "observed",
      pageSize: 1000,
    });
  });

  it("returns no groups for an empty catalog", async () => {
    serveItems();
    expect(await getCategoryLeaderboards()).toEqual([]);
  });
});

describe("getCategory", () => {
  it("returns the matching group", async () => {
    serveItems(item("github-mcp"));
    const group = await getCategory("version-control");
    expect(group?.total).toBe(1);
  });

  it("returns null for an unknown slug", async () => {
    serveItems(item("github-mcp"));
    expect(await getCategory("nope")).toBeNull();
  });

  it("returns null for a category with no servers", async () => {
    serveItems(item("github-mcp"));
    expect(await getCategory("database")).toBeNull();
  });
});
