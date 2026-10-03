/**
 * Normalize and apply `RandomizeSpec` to choice (or row/col) sequences.
 *
 * Pure display-order helpers — export codes / choice values are unchanged.
 * Callers pass a stable per-respondent ordinal (or numeric seed) so flip /
 * rotate / shuffle outcomes do not re-roll on revisit.
 */
import {
  RandomizeStrategySchema,
  type RandomizeSpec,
  type RandomizeStrategy,
} from "./shared/input-spec.ts";

export type NormalizedRandomize = {
  strategy: RandomizeStrategy;
  items: "shuffle" | "pin";
  groups: "shuffle" | "pin";
  /**
   * Boolean / strategy-string shorthands ignore `Choice.group` and order the
   * whole list. Only the structured object form honors group partitions.
   */
  ignoreGroups: boolean;
};

/** Minimal choice shape needed for ordering. */
export type OrderableChoice = {
  lockPosition?: true;
  group?: string;
};

/** Self-contained pure ordering implementation. Its functions share no host
 * globals other than standard JavaScript builtins, allowing native adapters to
 * generate the same respondent runtime without duplicating ordering semantics. */
export function createRandomizeOrderTools() {
  function normalizeRandomizeSpec(
    spec: RandomizeSpec | undefined,
  ): NormalizedRandomize | null {
    if (spec === undefined || spec === false) return null;
    if (spec === true) {
      return {
        strategy: "shuffle",
        items: "shuffle",
        groups: "shuffle",
        ignoreGroups: true,
      };
    }
    if (typeof spec === "string") {
      // Same flat semantics as `true`, with a non-shuffle strategy — `[ROTATE]` /
      // `[FLIP]` do not imply Decipher `shuffle="…,groups"` unless the author
      // uses structured `{ groups, items }`.
      return {
        strategy: spec,
        items: "shuffle",
        groups: "shuffle",
        ignoreGroups: true,
      };
    }
    return {
      strategy: spec.strategy ?? "shuffle",
      items: spec.items ?? "shuffle",
      groups: spec.groups ?? "shuffle",
      ignoreGroups: false,
    };
  }

  /** True when the spec will reorder at least items or groups. */
  function randomizeSpecEnabled(spec: RandomizeSpec | undefined): boolean {
    const normalized = normalizeRandomizeSpec(spec);
    if (!normalized) return false;
    return normalized.items !== "pin" || normalized.groups !== "pin";
  }

  /**
   * Reorder `choices` according to `spec` using a stable respondent ordinal.
   * Locked choices keep their slots within the sequence being ordered.
   */
  function applyRandomizeOrder<T extends OrderableChoice>(
    choices: readonly T[],
    spec: RandomizeSpec | undefined,
    respondentOrdinal: number,
  ): T[] {
    const normalized = normalizeRandomizeSpec(spec);
    if (!normalized || choices.length <= 1) return [...choices];
    if (normalized.items === "pin" && normalized.groups === "pin") {
      return [...choices];
    }

    const ordinal = normalizeOrdinal(respondentOrdinal);

    if (normalized.ignoreGroups) {
      return reorderWithLocks(choices, (unlocked) =>
        applyStrategy(unlocked, normalized.strategy, ordinal, 0),
      );
    }

    const partitions = partitionByGroup(choices);
    let groupOrder = partitions;
    if (normalized.groups !== "pin" && partitions.length > 1) {
      groupOrder = applyStrategy(partitions, normalized.strategy, ordinal, 1);
    }

    return groupOrder.flatMap((group, groupIndex) => {
      if (normalized.items === "pin" || group.length <= 1) return [...group];
      return reorderWithLocks(group, (unlocked) =>
        applyStrategy(unlocked, normalized.strategy, ordinal, 2 + groupIndex),
      );
    });
  }

  function normalizeOrdinal(respondentOrdinal: number): number {
    if (!Number.isFinite(respondentOrdinal)) return 0;
    const n = Math.trunc(respondentOrdinal);
    return n < 0 ? 0 : n;
  }

  function partitionByGroup<T extends OrderableChoice>(
    choices: readonly T[],
  ): T[][] {
    const partitions: T[][] = [];
    const groupBuckets = new Map<string, T[]>();
    for (const choice of choices) {
      const groupId = choice.group?.trim();
      if (!groupId) {
        // Ungrouped choices are free individuals (Decipher recluster model),
        // not one shared '' mega-block.
        partitions.push([choice]);
        continue;
      }
      let bucket = groupBuckets.get(groupId);
      if (!bucket) {
        bucket = [];
        groupBuckets.set(groupId, bucket);
        partitions.push(bucket);
      }
      bucket.push(choice);
    }
    return partitions;
  }

  function reorderWithLocks<T extends OrderableChoice>(
    choices: readonly T[],
    reorderUnlocked: (unlocked: T[]) => T[],
  ): T[] {
    const unlocked = choices.filter((choice) => !choice.lockPosition);
    if (unlocked.length <= 1) return [...choices];
    const reordered = reorderUnlocked(unlocked);
    let index = 0;
    return choices.map((choice) =>
      choice.lockPosition ? choice : reordered[index++]!,
    );
  }

  function applyStrategy<T>(
    items: readonly T[],
    strategy: RandomizeStrategy,
    ordinal: number,
    channel: number,
  ): T[] {
    if (items.length <= 1) return [...items];
    switch (strategy) {
      case "shuffle":
        return seededShuffle(items, mixSeed(ordinal, channel));
      case "flip":
        return ordinal % 2 === 0 ? [...items] : [...items].reverse();
      case "rflip":
        return ordinal % 2 === 0 ? [...items].reverse() : [...items];
      case "rotate": {
        const k = ordinal % items.length;
        return [...items.slice(k), ...items.slice(0, k)];
      }
      case "rrotate": {
        const k = ordinal % items.length;
        if (k === 0) return [...items];
        return [
          ...items.slice(items.length - k),
          ...items.slice(0, items.length - k),
        ];
      }
    }
  }

  /** Mulberry32 — small deterministic PRNG for shuffle. */
  function seededShuffle<T>(items: readonly T[], seed: number): T[] {
    const out = [...items];
    let state = seed >>> 0;
    const next = (): number => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      const tmp = out[i]!;
      out[i] = out[j]!;
      out[j] = tmp;
    }
    return out;
  }

  function mixSeed(ordinal: number, channel: number): number {
    let h = (ordinal >>> 0) ^ Math.imul(channel + 1, 0x9e3779b9);
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return (h ^ (h >>> 16)) >>> 0;
  }
  return { normalizeRandomizeSpec, randomizeSpecEnabled, applyRandomizeOrder };
}
export const {
  normalizeRandomizeSpec,
  randomizeSpecEnabled,
  applyRandomizeOrder,
} = createRandomizeOrderTools();

export function isRandomizeStrategy(value: string): value is RandomizeStrategy {
  return RandomizeStrategySchema.safeParse(value).success;
}
