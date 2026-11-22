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
    });
    expect(normalizeRandomizeSpec("flip")).toEqual({
      strategy: "flip",
      items: "shuffle",
      groups: "shuffle",
    });
    expect(normalizeRandomizeSpec("rotate")).toEqual({
      strategy: "rotate",
      items: "shuffle",
      groups: "shuffle",
    });
    expect(normalizeRandomizeSpec({ groups: "pin" })).toEqual({
      strategy: "shuffle",
      items: "shuffle",
      groups: "pin",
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
    { value: 99, locked: true as const },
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

  it("keeps locked slots fixed under shuffle", () => {
    const ordered = applyRandomizeOrder(scale, true, 42);
    expect(ordered[4]?.value).toBe(99);
    expect(new Set(values(ordered))).toEqual(new Set([1, 2, 3, 4, 99]));
  });

  it("keeps the declared order when items are pinned", () => {
    expect(values(applyRandomizeOrder(scale, { items: "pin" }, 5))).toEqual(
      values(scale),
    );
    expect(randomizeSpecEnabled({ items: "pin" })).toBe(false);
  });

  it("is stable for the same ordinal", () => {
    const a = values(applyRandomizeOrder(scale, true, 7));
    const b = values(applyRandomizeOrder(scale, true, 7));
    expect(a).toEqual(b);
  });
});
