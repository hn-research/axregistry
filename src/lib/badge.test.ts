import { describe, it, expect } from "vitest";
import { badgeMessage, renderBadge, type BadgeState } from "./badge";

const STATES: BadgeState[] = [
  { kind: "attested", signals: 3 },
  { kind: "observed", repos: 12 },
  { kind: "claimed" },
  { kind: "listed" },
];

describe("badgeMessage", () => {
  it.each([
    [{ kind: "attested", signals: 3 }, "attested 3 signals"],
    [{ kind: "observed", repos: 12 }, "observed in 12 repos"],
    [{ kind: "observed", repos: 0 }, "observed in 0 repos"],
    [{ kind: "claimed" }, "claimed"],
    [{ kind: "listed" }, "listed"],
  ] as [BadgeState, string][])("%j -> %s", (state, expected) => {
    expect(badgeMessage(state)).toBe(expected);
  });

  it.each(STATES)("never uses verdict language for %j", (state) => {
    expect(badgeMessage(state)).not.toMatch(/verified|safe|trusted/i);
  });
});

describe("renderBadge", () => {
  it.each(STATES)("renders a labelled svg for %j", (state) => {
    const svg = renderBadge(state);
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg.trimEnd().endsWith("</svg>")).toBe(true);
    expect(svg).toContain(`aria-label="ax-ray: ${badgeMessage(state)}"`);
  });

  it.each([
    [{ kind: "attested", signals: 3 }, "#16a34a"],
    [{ kind: "observed", repos: 1 }, "#0d9488"],
    [{ kind: "claimed" }, "#2563eb"],
    [{ kind: "listed" }, "#6b7280"],
  ] as [BadgeState, string][])("%j uses color %s", (state, color) => {
    expect(renderBadge(state)).toContain(`fill="${color}"`);
  });

  it("sizes the badge from the text length", () => {
    expect(renderBadge({ kind: "listed" })).toContain('width="98"');
    expect(renderBadge({ kind: "claimed" })).toContain('width="104.5"');
  });

  it("makes longer messages wider", () => {
    const width = (s: string) => Number(/width="([\d.]+)"/.exec(s)![1]);
    expect(width(renderBadge({ kind: "observed", repos: 1000 }))).toBeGreaterThan(
      width(renderBadge({ kind: "listed" })),
    );
  });
});
