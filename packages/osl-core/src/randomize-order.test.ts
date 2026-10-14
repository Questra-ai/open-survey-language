import { describe, expect, it } from "vitest";
import { RandomizeSpecSchema } from "./shared/input-spec.ts";
import {
  applyRandomizeOrder,
  isRandomizeStrategy,
  normalizeRandomizeSpec,
  randomizeSpecEnabled,
  type OrderableChoice,
} from "./randomize-order.ts";

function values<T extends string | number>(
  choices: readonly { value: T }[],
): T[] {
  return choices.map((choice) => choice.value);
}

describe("RandomizeSpecSchema", () => {
  it("accepts boolean, strategy string, and structured forms", () => {
    expect(RandomizeSpecSchema.parse(true)).toBe(true);
    expect(RandomizeSpecSchema.parse(false)).toBe(false);
    expect(RandomizeSpecSchema.parse("flip")).toBe("flip");
    expect(RandomizeSpecSchema.parse("rrotate")).toBe("rrotate");
    expect(
      RandomizeSpecSchema.parse({ strategy: "flip", groups: "pin" }),
    ).toEqual({ strategy: "flip", groups: "pin" });
  });

  it("rejects unknown strategies", () => {
    expect(RandomizeSpecSchema.safeParse("flipp").success).toBe(false);
    expect(RandomizeSpecSchema.safeParse({ strategy: "spin" }).success).toBe(
      false,
    );
  });
});

describe("normalizeRandomizeSpec", () => {
  it("maps shorthands to structured defaults", () => {
    expect(normalizeRandomizeSpec(undefined)).toBeNull();
    expect(normalizeRandomizeSpec(false)).toBeNull();
    expect(normalizeRandomizeSpec(true)).toEqual({
      strategy: "shuffle",
      items: "shuffle",
      groups: "shuffle",
      ignoreGroups: true,
    });
    expect(normalizeRandomizeSpec("flip")).toEqual({
      strategy: "flip",
      items: "shuffle",
      groups: "shuffle",
      ignoreGroups: true,
    });
    expect(normalizeRandomizeSpec("rotate")).toEqual({
      strategy: "rotate",
      items: "shuffle",
      groups: "shuffle",
      ignoreGroups: true,
    });
    expect(normalizeRandomizeSpec({ groups: "pin" })).toEqual({
      strategy: "shuffle",
      items: "shuffle",
      groups: "pin",
      ignoreGroups: false,
    });
  });

  it("reports enabled when items or groups can move", () => {
    expect(randomizeSpecEnabled(true)).toBe(true);
    expect(randomizeSpecEnabled("flip")).toBe(true);
    expect(randomizeSpecEnabled({ items: "pin", groups: "pin" })).toBe(false);
    expect(randomizeSpecEnabled(false)).toBe(false);
    expect(isRandomizeStrategy("flip")).toBe(true);
    expect(isRandomizeStrategy("nope")).toBe(false);
  });
});

describe("applyRandomizeOrder", () => {
  const scale = [
    { value: 1 },
    { value: 2 },
    { value: 3 },
    { value: 4 },
    { value: 99, lockPosition: true as const },
  ];

  it("flip yields only identity or reverse of unlocked items", () => {
    expect(values(applyRandomizeOrder(scale, "flip", 0))).toEqual([
      1, 2, 3, 4, 99,
    ]);
    expect(values(applyRandomizeOrder(scale, "flip", 1))).toEqual([
      4, 3, 2, 1, 99,
    ]);
    expect(values(applyRandomizeOrder(scale, "flip", 2))).toEqual([
      1, 2, 3, 4, 99,
    ]);
  });

  it("rflip uses the opposite phase", () => {
    expect(values(applyRandomizeOrder(scale, "rflip", 0))).toEqual([
      4, 3, 2, 1, 99,
    ]);
    expect(values(applyRandomizeOrder(scale, "rflip", 1))).toEqual([
      1, 2, 3, 4, 99,
    ]);
  });

  it("rotate and rrotate cycle unlocked items", () => {
    const three: (OrderableChoice & { value: number })[] = [
      { value: 1 },
      { value: 2 },
      { value: 3 },
    ];
    expect(values(applyRandomizeOrder(three, "rotate", 0))).toEqual([1, 2, 3]);
    expect(values(applyRandomizeOrder(three, "rotate", 1))).toEqual([2, 3, 1]);
    expect(values(applyRandomizeOrder(three, "rotate", 2))).toEqual([3, 1, 2]);
    expect(values(applyRandomizeOrder(three, "rrotate", 1))).toEqual([3, 1, 2]);
    expect(values(applyRandomizeOrder(three, "rrotate", 2))).toEqual([2, 3, 1]);
  });

  it("keeps lockPosition slots fixed under shuffle", () => {
    const ordered = applyRandomizeOrder(scale, true, 42);
    expect(ordered[4]?.value).toBe(99);
    expect(new Set(values(ordered))).toEqual(new Set([1, 2, 3, 4, 99]));
  });

  it("pins group order while flipping items inside groups", () => {
    const grouped = [
      { value: 1, group: "A" },
      { value: 2, group: "A" },
      { value: 3, group: "B" },
      { value: 4, group: "B" },
    ];
    const flipped = applyRandomizeOrder(
      grouped,
      { strategy: "flip", groups: "pin" },
      1,
    );
    expect(values(flipped)).toEqual([2, 1, 4, 3]);
  });

  it("sparse KEEP TOGETHER: ungrouped are singletons; tagged pair stays adjacent", () => {
    const sparse = [
      { value: "A" },
      { value: "B" },
      { value: "C" },
      { value: "D", group: "de" },
      { value: "E", group: "de" },
      { value: "F" },
    ];
    const spec = { groups: "shuffle" as const, items: "pin" as const };

    // Document order is stable when groups are pinned.
    expect(
      values(applyRandomizeOrder(sparse, { ...spec, groups: "pin" }, 0)),
    ).toEqual(["A", "B", "C", "D", "E", "F"]);

    const seenPairPositions = new Set<number>();
    const seenOrders = new Set<string>();
    for (let ordinal = 0; ordinal < 64; ordinal++) {
      const ordered = values(applyRandomizeOrder(sparse, spec, ordinal));
      expect(new Set(ordered)).toEqual(new Set(["A", "B", "C", "D", "E", "F"]));
      const d = ordered.indexOf("D");
      const e = ordered.indexOf("E");
      expect(Math.abs(d - e)).toBe(1);
      // Within-group item order stays pinned (D before E).
      expect(ordered.slice(Math.min(d, e), Math.max(d, e) + 1)).toEqual([
        "D",
        "E",
      ]);
      seenPairPositions.add(Math.min(d, e));
      seenOrders.add(ordered.join(","));
    }
    // Free punches interleave with the DE block across ordinals (not glued ABCF).
    expect(seenPairPositions.size).toBeGreaterThan(1);
    expect(seenOrders.size).toBeGreaterThan(1);
    expect(
      [...seenOrders].some((order) => {
        const parts = order.split(",");
        const a = parts.indexOf("A");
        const f = parts.indexOf("F");
        const d = parts.indexOf("D");
        return (a < d && f > d + 1) || (f < d && a > d + 1);
      }),
    ).toBe(true);
  });

  it("fully grouped list keeps named partitions; exclusive ungrouped is its own singleton", () => {
    const stores = [
      { value: "aldi", group: "groceryStore" },
      { value: "kroger", group: "groceryStore" },
      { value: "walmart", group: "massStore" },
      { value: "none" },
    ];
    const ordered = values(
      applyRandomizeOrder(stores, { groups: "shuffle", items: "pin" }, 3),
    );
    expect(new Set(ordered)).toEqual(
      new Set(["aldi", "kroger", "walmart", "none"]),
    );
    const aldi = ordered.indexOf("aldi");
    const kroger = ordered.indexOf("kroger");
    expect(Math.abs(aldi - kroger)).toBe(1);
    expect(
      ordered.slice(Math.min(aldi, kroger), Math.max(aldi, kroger) + 1),
    ).toEqual(["aldi", "kroger"]);
  });

  it("is stable for the same ordinal", () => {
    const a = values(applyRandomizeOrder(scale, true, 7));
    const b = values(applyRandomizeOrder(scale, true, 7));
    expect(a).toEqual(b);
  });
});
