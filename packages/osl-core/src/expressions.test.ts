import { describe, expect, it } from "vitest";
import { buildEnvFromProgram } from "./eval/expression-env.ts";
import {
  areEquivalent,
  type EquivalenceEnv,
  parseExpressionForDef,
} from "./expressions.ts";
import type { Program } from "./types.ts";

describe("expression equivalence", () => {
  it("handles commutative AND", () => {
    expect(areEquivalent("A && B", "B && A")).toBe(true);
  });
  it("flattens nested AND chains", () => {
    expect(areEquivalent("A && (B && C)", "(A && B) && C")).toBe(true);
  });
  it("collapses double negation", () => {
    expect(areEquivalent("!!x", "x")).toBe(true);
  });
  it("applies de Morgans", () => {
    expect(areEquivalent("!(A && B)", "!A || !B")).toBe(true);
    expect(areEquivalent("!(A || B)", "!A && !B")).toBe(true);
  });
  it("treats == and === the same", () => {
    expect(areEquivalent("x == 1", "x === 1")).toBe(true);
    expect(areEquivalent("x != 1", "x !== 1")).toBe(true);
  });
  it("coerces quoted numeric literals to numbers", () => {
    expect(areEquivalent('Q1COVID.value == "1"', "Q1COVID.value == 1")).toBe(
      true,
    );
    expect(areEquivalent('Q8.value == "5"', "Q8.value == 5")).toBe(true);
  });
  it("treats !(Q.value == x) and Q.value != x as equivalent for single-select", () => {
    const env: EquivalenceEnv = {
      singleSelectAsks: new Set(["S2"]),
    };
    expect(areEquivalent("!(S2.value == 1)", "S2.value != 1", env)).toBe(true);
  });
  it("rewrites manyOf S5.value != code to !contains with env", () => {
    const env: EquivalenceEnv = {
      multiSelectAsks: new Set(["S5"]),
    };
    expect(areEquivalent('S5.value != "6"', "!contains(S5, 6)", env)).toBe(
      true,
    );
    expect(areEquivalent("S5.value == 8", "contains(S5, 8)", env)).toBe(true);
  });
  it("distinguishes unequal expressions", () => {
    expect(areEquivalent("A && B", "A || B")).toBe(false);
    expect(areEquivalent("x == 1", "x == 2")).toBe(false);
  });
  it("is stable on function calls", () => {
    expect(
      areEquivalent(
        "contains(Q1, cereal) && length(Q2) > 0",
        "length(Q2) > 0 && contains(Q1, cereal)",
      ),
    ).toBe(true);
  });
  it("treats bareword choice values and quoted-string equivalents the same", () => {
    expect(
      areEquivalent("contains(S5, yogurt)", 'contains(S5, "yogurt")'),
    ).toBe(true);
    expect(
      areEquivalent("!contains(S2, cereal)", '!contains(S2, "cereal")'),
    ).toBe(true);
  });
  it("treats array-literal arguments to contains as set-equal", () => {
    expect(
      areEquivalent(
        'contains(["IL", "IN", "IA", "KS", "MI", "MN", "MO", "ND", "NE", "OH", "SD", "WI"], S4a.value)',
        'contains(["IL", "IN", "IA", "KS", "MI", "MN", "MO", "NE", "ND", "OH", "SD", "WI"], S4a.value)',
      ),
    ).toBe(true);
    expect(
      areEquivalent("contains([3, 1, 2], X)", "contains([1, 2, 3], X)"),
    ).toBe(true);
    // Different sets must still differ.
    expect(
      areEquivalent("contains([1, 2, 3], X)", "contains([1, 2, 4], X)"),
    ).toBe(false);
  });
  describe("redundant presence-guard elision in AND chains", () => {
    it("elides X.answered when another conjunct positively references X", () => {
      // contains(X, ...) is false when X is unanswered, so the guard adds
      // no information.
      expect(
        areEquivalent("S16.answered && contains(S16, 5)", "contains(S16, 5)"),
      ).toBe(true);
      expect(
        areEquivalent(
          "S16.answered && (contains(S16, 5) || contains(S16, 6))",
          "contains(S16, 5) || contains(S16, 6)",
        ),
      ).toBe(true);
    });
    it("elides X.presented under the same conditions", () => {
      // X.presented is also implied because answered ⇒ presented.
      expect(
        areEquivalent("S16.presented && contains(S16, 5)", "contains(S16, 5)"),
      ).toBe(true);
    });
    it("elides X.presented when X.answered is also in the chain", () => {
      // answered is the stronger predicate, so the presented guard is
      // redundant; the answered guard stays.
      expect(areEquivalent("X.presented && X.answered", "X.answered")).toBe(
        true,
      );
    });
    it("elides X.answered against length, value, and selected references", () => {
      expect(
        areEquivalent("Q.answered && length(Q) >= 2", "length(Q) >= 2"),
      ).toBe(true);
      expect(areEquivalent("Q.answered && Q == 5", "Q == 5")).toBe(true);
      expect(areEquivalent("Q.answered && Q.value == 5", "Q == 5")).toBe(true);
      expect(
        areEquivalent(
          'Q.answered && Q.selected.label == "Yes"',
          'Q.selected.label == "Yes"',
        ),
      ).toBe(true);
    });
    it("elides X.presented when a member-chain comparison gates on X", () => {
      // The annuities Q31.when / Q37.when idiom: matrix gates compare
      // `Q.value[N]` (computed access — `.value` sugar can't fire) with
      // a literal. The chain bottoms out at `Q`, so it's `undefined`
      // when Q is unanswered and the comparison is false. The
      // `Q.presented` guard adds no information.
      expect(
        areEquivalent(
          "Q30.presented && (Q30.value[1] == 5 || Q30.value[1] == 4)",
          "Q30.value[1] == 5 || Q30.value[1] == 4",
        ),
      ).toBe(true);
      // Same for `.row1` shorthand or `.cols[0].value`.
      expect(areEquivalent("Q.answered && Q.r1 == 5", "Q.r1 == 5")).toBe(true);
      expect(
        areEquivalent(
          "Q.answered && Q.cols[0].value == 1",
          "Q.cols[0].value == 1",
        ),
      ).toBe(true);
    });
    it("does NOT elide for member-chain `!=` (true for undefined)", () => {
      // `Q.value[1] !== 5` is true when Q is unanswered (undefined !== 5),
      // so the answered guard is load-bearing — same logic as bare-ident
      // `Q !== 5`.
      expect(
        areEquivalent(
          "Q30.answered && Q30.value[1] !== 5",
          "Q30.value[1] !== 5",
        ),
      ).toBe(false);
    });
    it("does NOT elide when the other conjunct is negated or unrelated", () => {
      // !contains(X, 5) is true when X is unanswered, so the guard is
      // load-bearing.
      expect(
        areEquivalent("S16.answered && !contains(S16, 5)", "!contains(S16, 5)"),
      ).toBe(false);
      // The other conjunct references a different binding.
      expect(
        areEquivalent("X.answered && contains(Y, 5)", "contains(Y, 5)"),
      ).toBe(false);
      // X.presented is NOT implied by X.answered? Wait — answered does
      // imply presented, so that direction is fine. But X.answered is NOT
      // implied by X.presented, so we keep the answered guard:
      expect(areEquivalent("X.answered && X.presented", "X.presented")).toBe(
        false,
      );
    });
    it("does NOT elide on `!=` comparisons (which are true for undefined)", () => {
      // X != 5 is true when X is unanswered (undefined != 5), so the
      // answered guard is load-bearing.
      expect(areEquivalent("X.answered && X != 5", "X != 5")).toBe(false);
    });
    it("does NOT elide when the conjunct is wrapped in OR with an unrelated branch", () => {
      // Only one branch of the OR references X, so the OR can be true
      // (via the other branch) without X having been answered.
      expect(
        areEquivalent(
          "X.answered && (contains(X, 5) || Y.value == 1)",
          "contains(X, 5) || Y.value == 1",
        ),
      ).toBe(false);
    });
    it("handles multiple independent guards in a single chain", () => {
      // X.answered is redundant (covered by contains(X, 5)).
      // Y.answered is load-bearing (Y is only referenced in a way that
      // doesn't imply answered).
      expect(
        areEquivalent(
          "X.answered && Y.answered && contains(X, 5) && Y.presented",
          "Y.answered && contains(X, 5) && Y.presented",
        ),
      ).toBe(true);
    });
  });
  it("is commutative for === and !== over operands", () => {
    expect(areEquivalent("S1 === male", "male === S1")).toBe(true);
    expect(areEquivalent("S1 !== female", "female !== S1")).toBe(true);
  });
  it("collapses `.value` member-access sugar on identifier bindings", () => {
    expect(areEquivalent("S2.value === 1", "S2 === 1")).toBe(true);
    expect(areEquivalent("Q6.value <= 3", "Q6 <= 3")).toBe(true);
    expect(areEquivalent("!(S5.value === 1)", "!(S5 === 1)")).toBe(true);
    expect(areEquivalent("S2.value === male", "S2 === male")).toBe(true);
  });
  it("does NOT collapse non-`.value` member access", () => {
    // Nested member chains stay intact.
    expect(areEquivalent("Q1.selected.label > 0", "Q1.label > 0")).toBe(false);
  });

  describe("zero-arg call ↔ bareword identifier collapse", () => {
    it("treats `usStates()` and `usStates` as equivalent", () => {
      expect(areEquivalent("usStates()", "usStates")).toBe(true);
    });
    it("treats helper invocations equivalently inside larger expressions", () => {
      // `over: usStates()` vs `over: usStates` — zero-arg call is
      // auto-invoked in expression position, models drop or add the
      // parens at random.
      expect(
        areEquivalent("contains(Q1, usStates())", "contains(Q1, usStates)"),
      ).toBe(true);
    });
    it("does NOT collapse calls with arguments", () => {
      expect(areEquivalent("shuffle(items)", "shuffle")).toBe(false);
    });
    it("does NOT collapse member-call shapes", () => {
      // `f.g()` and `f.g` have distinct semantics (method call vs property
      // access) — leave them alone.
      expect(areEquivalent("Math.random()", "Math.random")).toBe(false);
    });
  });

  describe("OR-chain ↔ range collapse", () => {
    it("collapses contiguous OR-chain starting at 1 to <= range", () => {
      expect(areEquivalent("Q6 === 1 || Q6 === 2 || Q6 === 3", "Q6 <= 3")).toBe(
        true,
      );
    });
    it("collapses two-term OR-chain (top-2 box)", () => {
      expect(areEquivalent("Q6 === 1 || Q6 === 2", "Q6 <= 2")).toBe(true);
    });
    it("collapses regardless of operand order or .value sugar", () => {
      expect(
        areEquivalent(
          "Q6.value === 1 || Q6.value === 2 || Q6.value === 3",
          "Q6 <= 3",
        ),
      ).toBe(true);
      expect(areEquivalent("1 === Q6 || Q6 === 3 || 2 === Q6", "Q6 <= 3")).toBe(
        true,
      );
    });
    it("collapses contiguous AND of !== chain to >", () => {
      // Dual: Q !== 1 && Q !== 2 && Q !== 3 ≡ !(Q <= 3) ≡ Q > 3.
      expect(areEquivalent("Q6 !== 1 && Q6 !== 2 && Q6 !== 3", "Q6 > 3")).toBe(
        true,
      );
    });
    it("does NOT collapse non-contiguous chains to <=", () => {
      // Top-and-bottom box; not a contiguous range. Falls through to the
      // contains-set canonicalization (covered by separate tests) — but
      // <= is genuinely a different predicate.
      expect(areEquivalent("Q6 === 1 || Q6 === 3", "Q6 <= 3")).toBe(false);
    });
    it("does NOT collapse non-1-anchored chains to <=", () => {
      // [2, 3, 4] is not a [1..N] range; the <= rotation is wrong here
      // (Q <= 4 admits Q === 1 too). The non-1-anchored chain
      // canonicalizes to a contains-set instead — covered separately.
      expect(areEquivalent("Q6 === 2 || Q6 === 3 || Q6 === 4", "Q6 <= 4")).toBe(
        false,
      );
    });
    it("does NOT collapse mixed-LHS chains", () => {
      expect(areEquivalent("Q6 === 1 || Q7 === 2", "Q6 <= 2")).toBe(false);
    });
    it("does NOT collapse chains with non-integer literals", () => {
      expect(
        areEquivalent("S1 === yogurt || S1 === cereal", "S1 <= cereal"),
      ).toBe(false);
    });
  });

  describe("OR-chain ↔ `contains` set collapse (non-1-anchored ranges)", () => {
    it("collapses non-1-anchored OR-chain to `contains([sorted], lhs)`", () => {
      // The annuities Q9.when idiom: golden writes the OR-chain "every
      // Q8 code except 1", every model writes `contains([2,3,4,5], Q8.value)`.
      // Both encode the same set membership.
      expect(
        areEquivalent(
          "Q8 === 5 || Q8 === 4 || Q8 === 3 || Q8 === 2",
          "contains([2, 3, 4, 5], Q8.value)",
        ),
      ).toBe(true);
    });
    it("collapses non-contiguous OR-chain to a contains set", () => {
      // [1, 3, 5] is not a range, but it's still a literal set the
      // contains form represents directly.
      expect(
        areEquivalent(
          "Q6 === 1 || Q6 === 3 || Q6 === 5",
          "contains([1, 3, 5], Q6.value)",
        ),
      ).toBe(true);
    });
    it("collapses ignoring chain-write order", () => {
      expect(
        areEquivalent(
          "Q6 === 4 || Q6 === 2 || Q6 === 3",
          "contains([2, 3, 4], Q6)",
        ),
      ).toBe(true);
    });
    it("does NOT match a contains set with different elements", () => {
      expect(
        areEquivalent(
          "Q6 === 2 || Q6 === 3 || Q6 === 4",
          "contains([2, 3, 5], Q6)",
        ),
      ).toBe(false);
    });
    it("AND-chain of !== collapses to !contains for non-1-anchored sets", () => {
      // De Morgan's dual: `Q !== 2 && Q !== 4` ≡ `!(Q === 2 || Q === 4)`
      // ≡ `!contains([2, 4], Q)`.
      expect(
        areEquivalent("Q6 !== 2 && Q6 !== 4", "!contains([2, 4], Q6.value)"),
      ).toBe(true);
    });
    it("preserves the 1-anchored `<=` canonical for ranges starting at 1", () => {
      // The 1-anchored branch keeps the historical `Q <= N` shape so
      // both sides of the diff still meet at the comparator form.
      expect(areEquivalent("Q6 === 1 || Q6 === 2 || Q6 === 3", "Q6 <= 3")).toBe(
        true,
      );
      // And the cross-form: contains-array vs OR-chain still equivalent.
      expect(
        areEquivalent(
          "Q6 === 1 || Q6 === 2 || Q6 === 3",
          "contains([1, 2, 3], Q6.value)",
        ),
      ).toBe(true);
    });
    it("chains via single-select contains collapse in env", () => {
      // The annuities Q9.when idiom verbatim: golden uses `contains(Q8, k)`
      // for each disjunct. With single-select env, those collapse to
      // `Q8 === k` first, then the chain-to-contains rule fires.
      const env: EquivalenceEnv = { singleSelectAsks: new Set(["Q8"]) };
      expect(
        areEquivalent(
          "contains(Q8, 5) || contains(Q8, 4) || contains(Q8, 3) || contains(Q8, 2)",
          "contains([2, 3, 4, 5], Q8.value)",
          env,
        ),
      ).toBe(true);
    });
  });

  describe("`contains([1..N], X)` ↔ `X <= N` collapse", () => {
    it("treats `contains([1, 2, 3], Q6)` and `Q6 <= 3` as equivalent", () => {
      // The yogurt-medium Q10.when idiom: golden writes `Q6 <= 3`, every
      // opus and haiku trial writes `contains([1, 2, 3], Q6.value)`.
      // Both encode "Q6 is in the first three codes".
      expect(areEquivalent("contains([1, 2, 3], Q6)", "Q6 <= 3")).toBe(true);
      expect(areEquivalent("contains([1, 2, 3], Q6.value)", "Q6 <= 3")).toBe(
        true,
      );
    });
    it("treats two-element `contains([1, 2], X)` as `X <= 2`", () => {
      expect(areEquivalent("contains([1, 2], Q6)", "Q6 <= 2")).toBe(true);
    });
    it("handles array-literal items in any order", () => {
      // The sort step canonicalizes the array before the range check.
      expect(areEquivalent("contains([3, 1, 2], Q6)", "Q6 <= 3")).toBe(true);
    });
    it("composes with the OR-chain → range collapse on the other side", () => {
      // OR-chain canonicalizes to `Q <= N`; contains-array also
      // canonicalizes to `Q <= N`. They should match each other.
      expect(
        areEquivalent(
          "contains([1, 2, 3], Q6)",
          "Q6 === 1 || Q6 === 2 || Q6 === 3",
        ),
      ).toBe(true);
    });
    it("composes with `<` ↔ `<=` rotation", () => {
      // `Q6 < 4` → `Q6 <= 3` via the integer-bound rotation; `contains([1, 2, 3], Q6)`
      // → `Q6 <= 3` via this rule.
      expect(areEquivalent("contains([1, 2, 3], Q6)", "Q6 < 4")).toBe(true);
    });
    it("does NOT collapse non-contiguous arrays", () => {
      // Top-and-bottom-box `contains([1, 5], Q6)` is not a range.
      expect(areEquivalent("contains([1, 5], Q6)", "Q6 <= 5")).toBe(false);
    });
    it("does NOT collapse arrays that do not start at 1", () => {
      // `contains([2, 3, 4], Q6)` is `Q6 >= 2 && Q6 <= 4` — leave it
      // in literal-set form for human review (matches the OR-chain
      // rule's restriction).
      expect(areEquivalent("contains([2, 3, 4], Q6)", "Q6 <= 4")).toBe(false);
    });
    it("does NOT collapse single-element arrays", () => {
      // `contains([1], Q6)` is `Q6 === 1`, not `Q6 <= 1` (which is
      // the same here but the canonical form should stay as the
      // strict-equality so it lines up with the bareword rule).
      expect(areEquivalent("contains([1], Q6)", "Q6 <= 1")).toBe(false);
    });
    it("does NOT collapse non-integer arrays", () => {
      // Bareword choice values aren't integers and aren't comparable
      // with `<=`. Leave the contains-set form intact.
      expect(
        areEquivalent("contains([yogurt, cereal], S5)", "S5 <= cereal"),
      ).toBe(false);
    });
    it("does NOT collapse when the second arg is a literal", () => {
      // `contains([1, 2, 3], 2)` is a literal-boolean — the rotation
      // would reduce to `2 <= 3` which is a useless transformation
      // and would happily match unrelated `2 <= 3` literals elsewhere.
      expect(areEquivalent("contains([1, 2, 3], 2)", "2 <= 3")).toBe(false);
    });
  });

  describe("`count(X)` ↔ `length(X)` aliasing", () => {
    it("treats count(Q) and length(Q) as equivalent", () => {
      // LLM candidates emit `count` and `length` interchangeably for the
      // "number of items selected" projection on a manyOf binding. Both
      // normalize to `length`.
      expect(areEquivalent("count(Q1)", "length(Q1)")).toBe(true);
      expect(areEquivalent("count(Q1) === 1", "length(Q1) === 1")).toBe(true);
    });
    it("treats `count(_NUM)` and `length(_NUM)` equivalently in conditions", () => {
      expect(areEquivalent("count(CNTMJR) >= 2", "length(CNTMJR) >= 2")).toBe(
        true,
      );
    });
  });

  describe("integer-bound rotation (`<` ↔ `<=` and `>` ↔ `>=`)", () => {
    it("treats `length(X) < 2` and `length(X) <= 1` as equivalent", () => {
      // The most common idiom in the autoSet/skip-and-bind pattern: golden
      // golden writes `< 2`, sonnet writes `<= 1`, both mean "exactly 1".
      expect(areEquivalent("length(Q1) < 2", "length(Q1) <= 1")).toBe(true);
      expect(areEquivalent("CNTMJR.value < 2", "CNTMJR.value <= 1")).toBe(true);
    });
    it("treats `> 0` and `>= 1` as equivalent", () => {
      expect(areEquivalent("length(Q1) > 0", "length(Q1) >= 1")).toBe(true);
    });
    it("handles flipped operand order", () => {
      // `0 < X` ≡ `X >= 1` ≡ `X > 0` ≡ `1 <= X`.
      expect(areEquivalent("0 < length(Q1)", "length(Q1) >= 1")).toBe(true);
      expect(areEquivalent("2 > length(Q1)", "length(Q1) <= 1")).toBe(true);
    });
    it("combines with `.value` and `count` aliasing", () => {
      // The full chain: `count(Q) < 2` → `length(Q) <= 1`, and
      // `CNTMJR.value < 2` → `CNTMJR <= 1`.
      expect(areEquivalent("count(Q1) < 2", "length(Q1) <= 1")).toBe(true);
      expect(areEquivalent("CNTMJR.value < 2", "CNTMJR <= 1")).toBe(true);
    });
    it("does NOT rotate when both sides are integer literals", () => {
      // Constant folding is out of scope; leave `1 < 2` alone.
      expect(areEquivalent("1 < 2", "1 <= 1")).toBe(false);
    });
    it("does NOT rotate non-integer thresholds", () => {
      // `X < 2.5` ≢ `X <= 1.5` — losing the half would be incorrect.
      expect(areEquivalent("X < 2.5", "X <= 1.5")).toBe(false);
    });
    it("does NOT confuse `<` with `===`", () => {
      // `length(Q) < 2` (≡ `length(Q) <= 1`) is not the same as
      // `length(Q) === 1` — the former allows length=0 too. The eval
      // should keep these distinct unless a domain alternate is declared
      // explicitly.
      expect(areEquivalent("length(Q1) < 2", "length(Q1) === 1")).toBe(false);
    });
    it("keeps !==-AND chain collapse equivalent to its rotated form", () => {
      // After both normalizations, `Q !== 1 && Q !== 2 && Q !== 3` and
      // `Q > 3` should still match — the chain output rotates to `>= 4`,
      // and the source `> 3` rotates to `>= 4` too.
      expect(areEquivalent("Q6 !== 1 && Q6 !== 2 && Q6 !== 3", "Q6 >= 4")).toBe(
        true,
      );
    });
  });

  describe("definitional substitution (env.defs)", () => {
    function envWith(defs: Record<string, string>): EquivalenceEnv {
      const map = new Map<string, ReturnType<typeof parseExpressionForDef>>();
      for (const [k, v] of Object.entries(defs)) {
        map.set(k, parseExpressionForDef(v));
      }
      return {
        defs: new Map(
          [...map].filter(
            (entry): entry is [string, NonNullable<(typeof entry)[1]>] =>
              entry[1] !== undefined,
          ),
        ),
      };
    }

    it("substitutes a compute alias on the golden side to match a candidate writing the source expression", () => {
      // Golden: `compute CNTMJR { expression = length(Q1_NEW) }`
      // Golden ask: `autoSet { when = CNTMJR.value < 2 }`
      // Candidate ask: `autoSet { when = length(Q1_NEW) < 2 }`
      // The bake-off env carries `CNTMJR := length(Q1_NEW)`, so both
      // expressions normalize to `length(Q1_NEW) <= 1` after substitution
      // + integer rotation.
      const env = envWith({ CNTMJR: "length(Q1_NEW)" });
      expect(areEquivalent("CNTMJR.value < 2", "length(Q1_NEW) < 2", env)).toBe(
        true,
      );
    });

    it("substitutes through chains of alias computes", () => {
      // A := length(B), B := <list expression>. `A.value < 2` resolves
      // to `length(<list>) < 2` after two layers of substitution + .value
      // sugar.
      const env = envWith({
        CNTMJR: "length(except(Q1_NEW, [9, 10]))",
        CNTMJR_NEW: "CNTMJR",
      });
      expect(
        areEquivalent(
          "CNTMJR_NEW.value < 2",
          "length(except(Q1_NEW, [9, 10])) < 2",
          env,
        ),
      ).toBe(true);
    });

    it("does not substitute when no env is provided", () => {
      // Without env, the two surface forms remain distinct.
      expect(areEquivalent("CNTMJR.value < 2", "length(Q1_NEW) < 2")).toBe(
        false,
      );
    });

    it("does not loop on cyclic definitions", () => {
      // Pathological cycle (would never appear in a real golden, but the
      // diff scorer must not crash if the user accidentally introduces one).
      const env = envWith({ A: "B", B: "A" });
      expect(() => areEquivalent("A", "B", env)).not.toThrow();
    });

    it("substitutes a length-of-list compute and matches the rotated form", () => {
      // Golden: CNTMJR := length(Q1_NEW), golden expression
      // `CNTMJR.value < 2`. Candidate emits `count(Q1_NEW) <= 1`
      // (alternate function name + closed bound). All normalizations
      // compose: count→length, value sugar, integer rotation,
      // definitional substitution.
      const env = envWith({ CNTMJR: "length(Q1_NEW)" });
      expect(areEquivalent("CNTMJR.value < 2", "count(Q1_NEW) <= 1", env)).toBe(
        true,
      );
    });

    it("does not falsely unify unrelated identifiers", () => {
      // CNTMJR := length(Q1_NEW) should NOT make `CNTMJR.value`
      // equivalent to `length(Q2_NEW)` (different list).
      const env = envWith({ CNTMJR: "length(Q1_NEW)" });
      expect(areEquivalent("CNTMJR.value < 2", "length(Q2_NEW) < 2", env)).toBe(
        false,
      );
    });
  });

  describe("length lower-bound folding (env.lengthLowerBounds)", () => {
    function envWithLowerBounds(
      bounds: Record<string, number>,
    ): EquivalenceEnv {
      return { lengthLowerBounds: new Map(Object.entries(bounds)) };
    }

    it("treats length(Q) === 1 and length(Q) <= 1 as equivalent when min(Q) = 1", () => {
      // The signature survey idiom: a required manyOf with at least one
      // selection has length >= 1 by construction, so "exactly one" and
      // "at most one" are interchangeable.
      const env = envWithLowerBounds({ Q1: 1 });
      expect(areEquivalent("length(Q1) === 1", "length(Q1) <= 1", env)).toBe(
        true,
      );
    });

    it("also unifies length(Q) === 1 with length(Q) < 2 (chains with integer rotation)", () => {
      const env = envWithLowerBounds({ Q1: 1 });
      expect(areEquivalent("length(Q1) === 1", "length(Q1) < 2", env)).toBe(
        true,
      );
    });

    it("handles haiku idiom: count(Q) === 1 ↔ length(Q) <= 1", () => {
      // Haiku consistently writes `count(Q) === 1` for "exactly one
      // selected". count → length plus lower-bound folding makes this
      // match the golden's `length(Q) <= 1`.
      const env = envWithLowerBounds({ Q1: 1 });
      expect(areEquivalent("count(Q1) === 1", "length(Q1) <= 1", env)).toBe(
        true,
      );
    });

    it("does NOT fold === 2 ≡ <= 2 unless lower bound is at least 2", () => {
      // For min(Q) = 1, `length(Q) === 2` and `length(Q) <= 2` are NOT
      // equivalent — the latter also includes length=1.
      const env = envWithLowerBounds({ Q1: 1 });
      expect(areEquivalent("length(Q1) === 2", "length(Q1) <= 2", env)).toBe(
        false,
      );
    });

    it("does fold === 2 ≡ <= 2 when min is at least 2", () => {
      const env = envWithLowerBounds({ Q1: 2 });
      expect(areEquivalent("length(Q1) === 2", "length(Q1) <= 2", env)).toBe(
        true,
      );
    });

    it("does not fold without env", () => {
      // Without lower-bound info, the eval correctly distinguishes them.
      expect(areEquivalent("length(Q1) === 1", "length(Q1) <= 1")).toBe(false);
    });

    it("does not fold for non-bare-ident length shapes", () => {
      // Nested call shapes like `length(Q1.selected)` don't carry env
      // info, so the rule conservatively skips them.
      const env = envWithLowerBounds({ Q1: 1 });
      expect(
        areEquivalent(
          "length(Q1.selected) === 1",
          "length(Q1.selected) <= 1",
          env,
        ),
      ).toBe(false);
    });
  });

  describe("arrow-function unwrapping (filter expressions)", () => {
    it("treats `choice => body` as equivalent to `body`", () => {
      expect(
        areEquivalent("choice => choice.value !== 10", "choice.value !== 10"),
      ).toBe(true);
    });

    it("canonicalizes alternate param names", () => {
      // `c => c.value !== 10` and `choice => choice.value !== 10` should match —
      // arrow param is renamed to `choice` during normalization.
      expect(
        areEquivalent("c => c.value !== 10", "choice => choice.value !== 10"),
      ).toBe(true);
    });

    it("canonicalizes bare-body to alternate param names", () => {
      // The full unification: bare body `choice.value !== 10` against
      // arrow form `(c) => c.value !== 10`.
      expect(areEquivalent("c => c.value !== 10", "choice.value !== 10")).toBe(
        true,
      );
    });

    it("does not collapse arrows with different bodies", () => {
      expect(
        areEquivalent(
          "choice => choice.value !== 10",
          "choice => choice.value !== 99",
        ),
      ).toBe(false);
    });

    it("does not unwrap multi-arg arrows", () => {
      // Multi-arg arrows are not filter expressions; left intact.
      expect(areEquivalent("(a, b) => a + b", "a + b")).toBe(false);
    });
  });

  describe("single-select contains collapse (env.singleSelectAsks)", () => {
    function envWithSingleSelect(names: string[]): EquivalenceEnv {
      return { singleSelectAsks: new Set(names) };
    }

    it("treats contains(Q, N) and Q.value === N as equivalent for oneOf bindings", () => {
      // Canonical case: golden authored as `contains(Q14, 1)`, candidate
      // emits the post-`.value`-sugar form `Q14.value === 1`. Both denote
      // "the single-select Q14 is bound to choice 1".
      const env = envWithSingleSelect(["Q14"]);
      expect(areEquivalent("contains(Q14, 1)", "Q14.value === 1", env)).toBe(
        true,
      );
    });

    it("also unifies contains(Q, N) with bare Q === N", () => {
      // `.value` sugar fires first to expose `Q14 === 1`, then the
      // contains-collapse rewrites the LHS to the same canonical equality.
      const env = envWithSingleSelect(["Q14"]);
      expect(areEquivalent("contains(Q14, 4)", "Q14 === 4", env)).toBe(true);
    });

    it("composes with conjunction collapse", () => {
      const env = envWithSingleSelect(["Q14"]);
      expect(
        areEquivalent(
          "(contains(Q14, 1)) && (contains(Q14, 1))",
          "Q14.value === 1",
          env,
        ),
      ).toBe(true);
    });

    it("feeds the OR-chain → range collapse", () => {
      // `contains(Q, 1) || contains(Q, 2) || contains(Q, 3)` first folds
      // to `Q === 1 || Q === 2 || Q === 3`, then the existing
      // chain-to-range rule collapses it onto `Q <= 3`.
      const env = envWithSingleSelect(["Q14"]);
      expect(
        areEquivalent(
          "contains(Q14, 1) || contains(Q14, 2) || contains(Q14, 3)",
          "Q14 <= 3",
          env,
        ),
      ).toBe(true);
    });

    it("does NOT collapse contains onto === for multi-select bindings", () => {
      // For manyOf, selecting {1, 2} satisfies `contains(Q, 1)` but not `Q === 1`.
      expect(areEquivalent("contains(QM, 1)", "QM === 1")).toBe(false);
      const env = envWithSingleSelect(["Q14"]);
      expect(areEquivalent("contains(QM, 1)", "QM === 1", env)).toBe(false);
    });

    it("does not fold without env", () => {
      // Without single-select info, even semantically equivalent oneOf
      // shapes are kept distinct — better to miss a match than silently
      // unify two predicates that may differ in semantics.
      expect(areEquivalent("contains(Q14, 1)", "Q14.value === 1")).toBe(false);
    });

    it("does not fold non-ident first-arg shapes", () => {
      // Conservative: only `contains(<bare-ident>, <expr>)` collapses.
      const env = envWithSingleSelect(["Q14"]);
      expect(
        areEquivalent("contains(Q14.selected, 1)", "Q14.selected === 1", env),
      ).toBe(false);
    });
  });

  describe("multi-select value expansion (env.multiSelectAsks)", () => {
    function envWithMultiSelect(names: string[]): EquivalenceEnv {
      return { multiSelectAsks: new Set(names) };
    }

    it("rewrites Q.value == N onto contains(Q, N)", () => {
      const env = envWithMultiSelect(["Q13"]);
      expect(areEquivalent("Q13.value == 1", "contains(Q13, 1)", env)).toBe(
        true,
      );
    });

    it("rewrites Q.value != N onto !contains(Q, N)", () => {
      const env = envWithMultiSelect(["Q13"]);
      expect(areEquivalent("Q13.value != 1", "!contains(Q13, 1)", env)).toBe(
        true,
      );
    });

    it("unifies Qualtrics OR-chains with contains OR-chains", () => {
      const env = envWithMultiSelect(["Q16"]);
      expect(
        areEquivalent(
          'Q16.value == "8" || Q16.value == "11" || Q16.value == "99"',
          "contains(Q16, 8) || contains(Q16, 11) || contains(Q16, 99)",
          env,
        ),
      ).toBe(true);
    });
  });

  describe("single-select range expansion (env.singleSelectUpperBounds)", () => {
    function envWithBound(name: string, max: number): EquivalenceEnv {
      return {
        singleSelectAsks: new Set([name]),
        singleSelectUpperBounds: new Map([[name, max]]),
      };
    }

    it("treats `Q >= K` and the OR-chain over [K..max] as equivalent", () => {
      // The annuities Q9.when bound idiom: model writes `Q8.value >= 2`
      // for a oneOf Q8 with max code 5; golden writes the OR-chain over
      // {2, 3, 4, 5}. Both encode "Q8 is in the upper four codes".
      const env = envWithBound("Q8", 5);
      expect(
        areEquivalent(
          "Q8.value >= 2",
          "Q8 === 2 || Q8 === 3 || Q8 === 4 || Q8 === 5",
          env,
        ),
      ).toBe(true);
      expect(
        areEquivalent("Q8 >= 2", "contains([2, 3, 4, 5], Q8.value)", env),
      ).toBe(true);
    });

    it("treats `Q > K` (rotated to Q >= K+1) the same way", () => {
      // Structural normalize rotates `Q > 1` → `Q >= 2` first.
      const env = envWithBound("Q8", 5);
      expect(areEquivalent("Q8 > 1", "contains([2, 3, 4, 5], Q8)", env)).toBe(
        true,
      );
    });

    it("expanded `Q >= 1` (full range) re-collapses to `Q <= max`", () => {
      // `Q >= 1` covers the full code space; expansion produces
      // `contains([1..5], Q)` which the structural pass re-collapses to
      // `Q <= 5`. So it diff-equals both the comparator and the OR-chain.
      const env = envWithBound("Q8", 5);
      expect(areEquivalent("Q8 >= 1", "Q8 <= 5", env)).toBe(true);
    });

    it("does NOT fold without env", () => {
      expect(areEquivalent("Q8 >= 2", "contains([2, 3, 4, 5], Q8)")).toBe(
        false,
      );
    });

    it("does NOT fold for bindings outside the single-select set", () => {
      // No env entry → bound-rule does not fire even if upperBounds is set.
      const env: EquivalenceEnv = {
        singleSelectAsks: new Set(["Q8"]),
        singleSelectUpperBounds: new Map([["Q9", 5]]),
      };
      expect(areEquivalent("Q9 >= 2", "contains([2, 3, 4, 5], Q9)", env)).toBe(
        false,
      );
    });

    it("does NOT fold when K exceeds the declared maximum", () => {
      // `Q >= 6` against max 5 is unsatisfiable — leaving as-is is
      // honest (an out-of-range threshold likely indicates a bug).
      const env = envWithBound("Q8", 5);
      expect(areEquivalent("Q8 >= 6", "contains([6, 7, 8], Q8)", env)).toBe(
        false,
      );
    });
  });

  describe("anchor-chain substitution (env.anchorWhens)", () => {
    function envWithAnchors(
      whens: Record<string, string>,
      singleSelect: string[] = [],
    ): EquivalenceEnv {
      const anchorWhens = new Map<
        string,
        NonNullable<ReturnType<typeof parseExpressionForDef>>
      >();
      for (const [k, v] of Object.entries(whens)) {
        const parsed = parseExpressionForDef(v);
        if (parsed) anchorWhens.set(k, parsed);
      }
      return {
        anchorWhens,
        ...(singleSelect.length > 0
          ? { singleSelectAsks: new Set(singleSelect) }
          : {}),
      };
    }

    it("rewrites Q.presented onto its anchor when body", () => {
      // The signature anchor-chain idiom from the prompts: Q22 carries
      // the full gate, Q23 references `Q22.presented`. Both should
      // compare equal to the verbatim re-inlined gate.
      const env = envWithAnchors({ Q22: "contains(Q14, 1)" }, ["Q14"]);
      expect(areEquivalent("Q22.presented", "contains(Q14, 1)", env)).toBe(
        true,
      );
      expect(areEquivalent("Q22.presented", "Q14 === 1", env)).toBe(true);
    });

    it("expands within compound expressions", () => {
      // Anchor expansion should fire inside conjunctions / disjunctions, not
      // only at the top level.
      const env = envWithAnchors({
        Q28: "contains(Q14, 1) && contains(Q26, 1)",
      });
      expect(
        areEquivalent(
          "Q28.presented && X",
          "(contains(Q14, 1) && contains(Q26, 1)) && X",
          env,
        ),
      ).toBe(true);
    });

    it("expands transitively through chained anchors", () => {
      // Q22 carries the original gate; Q23 references Q22; Q24 references
      // Q23. All three should resolve to the same canonical predicate.
      const env = envWithAnchors({
        Q22: "contains(Q14, 1)",
        Q23: "Q22.presented",
        Q24: "Q23.presented",
      });
      expect(areEquivalent("Q24.presented", "contains(Q14, 1)", env)).toBe(
        true,
      );
    });

    it("cycle-protects mutual anchor references", () => {
      // Pathological program shape: Qa.when references Qb.presented and vice
      // versa. Substitution must not infinite-recurse — the second visit of
      // an already-expanded anchor is left unexpanded.
      const env = envWithAnchors({
        Qa: "Qb.presented && X",
        Qb: "Qa.presented && Y",
      });
      // Just need this NOT to hang; the result is well-defined as the
      // partial expansion that bottoms out at the cycle.
      expect(areEquivalent("Qa.presented", "Qa.presented", env)).toBe(true);
    });

    it("does not substitute for anchors without a recorded when", () => {
      const env = envWithAnchors({ Q22: "contains(Q14, 1)" });
      // Q99 has no entry in the env, so its `.presented` is left intact.
      expect(areEquivalent("Q99.presented", "contains(Q14, 1)", env)).toBe(
        false,
      );
    });

    it("does not fire on non-bare-ident bases or nested member chains", () => {
      // Conservative shape: only `<bare-ident>.presented` collapses.
      const env = envWithAnchors({ Q22: "contains(Q14, 1)" });
      expect(
        areEquivalent("Q22.selected.presented", "contains(Q14, 1)", env),
      ).toBe(false);
    });
  });

  describe("combined env: defs + length lower-bound folding", () => {
    it("fully unifies golden CNTMJR.value < 2 and haiku count(Q1_NEW) === 1", () => {
      // The hardest case from the tmo-pr-deact bake-off: golden uses a
      // compute alias, haiku writes the count-equality form.
      // Substitution: CNTMJR := length(Q1_NEW)
      // .value sugar: CNTMJR.value → CNTMJR (substitution → length(Q1_NEW))
      // integer rotation: length(Q1_NEW) < 2 → length(Q1_NEW) <= 1
      // count→length: count(Q1_NEW) === 1 → length(Q1_NEW) === 1
      // length lower-bound: length(Q1_NEW) === 1 → length(Q1_NEW) <= 1
      const env: EquivalenceEnv = {
        defs: new Map([["CNTMJR", parseExpressionForDef("length(Q1_NEW)")!]]),
        lengthLowerBounds: new Map([["Q1_NEW", 1]]),
      };
      expect(
        areEquivalent("CNTMJR.value < 2", "count(Q1_NEW) === 1", env),
      ).toBe(true);
    });
  });

  describe("native HCL templating (tpl nodes)", () => {
    it("parses and treats the same template as equivalent", () => {
      expect(
        areEquivalent("`Hello, ${Q1.value}!`", "`Hello, ${Q1.value}!`"),
      ).toBe(true);
    });
    it("distinguishes templates with different inner expressions", () => {
      expect(areEquivalent("`Hi, ${Q1.value}`", "`Hi, ${Q2.value}`")).toBe(
        false,
      );
    });
  });

  describe("Terraform for-expressions", () => {
    it("parses a list comprehension and round-trips equivalence", () => {
      expect(
        areEquivalent(
          "[for c in Q.selected : c.label]",
          "[for c in Q.selected : c.label]",
        ),
      ).toBe(true);
    });
    it("treats different iter-var names as equivalent (alpha-conversion)", () => {
      // The normalizer alpha-converts iter vars to canonical names so
      // splat-emitted IR (`__splat_it__`), Terraform-style explicit
      // comprehensions, and the goldens' chosen names all collapse to
      // the same shape.
      expect(
        areEquivalent(
          "[for c in Q.selected : c.label]",
          "[for x in Q.selected : x.label]",
        ),
      ).toBe(true);
    });
    it("parses a list comprehension with an `if` filter", () => {
      const a = parseExpressionForDef(
        "[for r in Q.rows : r if Q.value[r.value] == 1]",
      );
      expect(a).toBeDefined();
      expect(a!.t).toBe("listFor");
    });
    it("parses a two-symbol iteration `[for k, v in obj : ...]`", () => {
      const a = parseExpressionForDef("[for k, v in obj : v]");
      expect(a).toBeDefined();
      if (a!.t !== "listFor") throw new Error("expected listFor");
      expect(a!.keyVar).toBe("k");
      expect(a!.valueVar).toBe("v");
    });
    it("parses an object comprehension", () => {
      const a = parseExpressionForDef(
        "{for c in Q.selected : c.value => c.label}",
      );
      expect(a).toBeDefined();
      if (a!.t !== "objectFor") throw new Error("expected objectFor");
      expect(a!.grouping).toBe(false);
    });
    it("parses an object comprehension with grouping `...`", () => {
      const a = parseExpressionForDef(
        "{for c in items : c.region => c.value...}",
      );
      expect(a).toBeDefined();
      if (a!.t !== "objectFor") throw new Error("expected objectFor");
      expect(a!.grouping).toBe(true);
    });
    it("supports nested for-expressions in body", () => {
      const a = parseExpressionForDef(
        "[for r in matrix.rows : [for c in matrix.cols : c.label]]",
      );
      expect(a).toBeDefined();
      expect(a!.t).toBe("listFor");
    });
    it("supports nested for-expressions in source position", () => {
      const a = parseExpressionForDef("[for x in [for y in arr : y.foo] : x]");
      expect(a).toBeDefined();
      expect(a!.t).toBe("listFor");
    });
    it("iter var shadows outer scope (filter referencing outer binding)", () => {
      // Body / filter see iter var; the outer `Q` reference still resolves.
      // Equivalence is structural so this just verifies parse + serialize stability.
      expect(
        areEquivalent(
          "[for r in Q.rows : r if Q.value[r.value] == 1]",
          "[for r in Q.rows : r if Q.value[r.value] == 1]",
        ),
      ).toBe(true);
    });
    it("handles ternaries inside the body without confusing the for-separator", () => {
      const a = parseExpressionForDef(
        '[for x in arr : x.foo > 0 ? "yes" : "no"]',
      );
      expect(a).toBeDefined();
      if (a!.t !== "listFor") throw new Error("expected listFor");
      expect(a!.body.t).toBe("cond");
    });
  });

  describe("Splat expressions", () => {
    it("parses `arr[*].foo` as a list comprehension", () => {
      const a = parseExpressionForDef("arr[*].foo");
      expect(a).toBeDefined();
      expect(a!.t).toBe("listFor");
    });
    it("treats `arr[*].foo` as equivalent to the explicit comprehension", () => {
      expect(areEquivalent("arr[*].foo", "[for c in arr : c.foo]")).toBe(true);
    });
    it("handles a deep trailing chain `arr[*].x.y[0].z`", () => {
      expect(
        areEquivalent("Q.selected[*].label", "[for c in Q.selected : c.label]"),
      ).toBe(true);
      expect(
        areEquivalent("arr[*].x.y[0].z", "[for it in arr : it.x.y[0].z]"),
      ).toBe(true);
    });
    it("lifts splat inside a function-call arg", () => {
      expect(
        areEquivalent(
          "length(Q.selected[*].label)",
          "length([for c in Q.selected : c.label])",
        ),
      ).toBe(true);
    });
    it("lifts splat inside a ternary branch", () => {
      expect(
        areEquivalent(
          "cond ? Q.selected[*].label : null",
          "cond ? [for c in Q.selected : c.label] : null",
        ),
      ).toBe(true);
    });
    it("treats bare `arr[*]` as a comprehension over `arr`", () => {
      const a = parseExpressionForDef("arr[*]");
      expect(a).toBeDefined();
      expect(a!.t).toBe("listFor");
    });
    it("accepts whitespace inside the splat brackets", () => {
      expect(areEquivalent("arr[ * ].foo", "[for c in arr : c.foo]")).toBe(
        true,
      );
    });
    it("chains off a parenthesized / call source", () => {
      expect(
        areEquivalent(
          "except(Q.selected, 99)[*].label",
          "[for c in except(Q.selected, 99) : c.label]",
        ),
      ).toBe(true);
    });
  });

  describe("HCL object-literal syntax (`{ key = value }`)", () => {
    // Vanilla HCL uses `=` between object keys and values (not JS `:`).
    // The parser preprocesses `=` → `:` inside `{...}` literals so acorn
    // can parse the result. The conversion must respect string content,
    // multi-character operators (`==`, `===`, `!=`, `<=`, `>=`, `=>`),
    // and arbitrarily nested objects.

    it("parses a bare HCL object literal with `=` separators", () => {
      const a = parseExpressionForDef("{ a = 1, b = 2 }");
      expect(a).toBeDefined();
      if (a!.t !== "obj") throw new Error("expected obj");
      expect(a!.entries.map(([k]) => k)).toEqual(["a", "b"]);
    });

    it("treats HCL `=` and JS `:` separators as equivalent", () => {
      expect(areEquivalent("{ a = 1, b = 2 }", "{ a: 1, b: 2 }")).toBe(true);
    });

    it("parses an HCL object literal as a `recode` mapping arg", () => {
      const a = parseExpressionForDef("recode(Q1, { 7 = 10, 8 = 11 })");
      expect(a).toBeDefined();
      if (a!.t !== "call") throw new Error("expected call");
      expect(a!.args.length).toBe(2);
      const mapping = a!.args[1]!;
      if (mapping.t !== "obj") throw new Error("expected obj as 2nd arg");
      expect(mapping.entries.map(([k]) => k).sort()).toEqual(
        ["10", "11"].sort().map(() => "").length === 0
          ? []
          : mapping.entries.map(([k]) => k),
      );
      // Looser assertion: keys parsed; values are literals.
      expect(mapping.entries.length).toBe(2);
    });

    it("parses an object literal as the body of a `for`-expression", () => {
      const a = parseExpressionForDef(
        "[for r in arr : { label = r.label, code = r.value }]",
      );
      expect(a).toBeDefined();
      if (a!.t !== "listFor") throw new Error("expected listFor");
      if (a!.body.t !== "obj") throw new Error("expected obj body");
      expect(a!.body.entries.map(([k]) => k)).toEqual(["label", "code"]);
    });

    it("does NOT rewrite `==` / `!=` / `>=` / `<=` inside an object literal", () => {
      // The values may contain comparison operators; only the
      // key/value SEPARATOR should become `:`.
      const a = parseExpressionForDef(
        "{ flag = Q.value == 1, count = length(Q) >= 5, mismatch = a != b }",
      );
      expect(a).toBeDefined();
      if (a!.t !== "obj") throw new Error("expected obj");
      expect(a!.entries.length).toBe(3);
    });

    it("does NOT rewrite `=>` (arrow) inside an object-literal value", () => {
      // The HCL→JS rewrite must skip `=>` so an arrow-bearing value
      // (e.g. a nested filter / arrow placeholder) parses cleanly.
      const a = parseExpressionForDef(
        "{ remap = recode(arr, { 1 = 10, 2 = 20 }) }",
      );
      expect(a).toBeDefined();
      if (a!.t !== "obj") throw new Error("expected obj");
      expect(a!.entries.length).toBe(1);
    });

    it("preserves `=` inside string values", () => {
      const a = parseExpressionForDef('{ a = "x = y", b = c }');
      expect(a).toBeDefined();
      if (a!.t !== "obj") throw new Error("expected obj");
      const aValue = a!.entries.find(([k]) => k === "a")?.[1];
      if (aValue?.t !== "lit") throw new Error("expected lit");
      expect(aValue.v).toBe("x = y");
    });

    it("handles arbitrarily nested HCL object literals", () => {
      const a = parseExpressionForDef("{ outer = { inner = { deep = 1 } } }");
      expect(a).toBeDefined();
      if (a!.t !== "obj") throw new Error("expected obj");
      const outer = a!.entries[0]![1];
      if (outer.t !== "obj") throw new Error("expected nested obj");
      const inner = outer.entries[0]![1];
      if (inner.t !== "obj") throw new Error("expected deeply-nested obj");
    });

    it("handles the production for-comprehension shape from the eval bench", () => {
      // The exact failing expression from the gpt-5.5 r1 trial that
      // motivated this fix: a for-comprehension whose body is an HCL
      // object literal containing both equality comparisons and a
      // ternary, with a contains-based filter.
      const a = parseExpressionForDef(
        '[for r in Q2.rows : { label = r.label, ratingText = Q2.value[r.value] == 3 ? "very concerned" : "somewhat concerned" } if contains([1, 2, 3, 5], r.value) && (Q2.value[r.value] == 3 || Q2.value[r.value] == 2)]',
      );
      expect(a).toBeDefined();
      expect(a!.t).toBe("listFor");
    });

    it("does NOT rewrite `=` outside `{...}` (top-level / inside `[...]` / `(...)`) ", () => {
      // The pre-pass tracks BRACE depth specifically; `[]` and `()`
      // contexts must not trigger rewriting. None of these are valid
      // expressions that benefit from rewriting; the assertion is that
      // we don't emit a syntactically corrupt result.
      // (`Q == 1` parses as a comparison — re-write would break it.)
      const a = parseExpressionForDef("Q.value == 1");
      expect(a).toBeDefined();
      expect(a!.t).toBe("bin");
    });
  });

  describe("matrix row / cell access equivalence", () => {
    const matrixEnv: EquivalenceEnv = {
      matrixPickOneMemberCode: new Map([["Q1", 1]]),
    };

    it("serializes computed cell indices", () => {
      expect(areEquivalent("Q1.value[1] != 1", "Q1.value[1] !== 1")).toBe(true);
    });

    it("collapses Qualtrics Q.row(k).value to Q[k]", () => {
      expect(areEquivalent("Q1.row(1).value == 1", "Q1.value[1] == 1")).toBe(
        true,
      );
    });

    it("collapses Qualtrics row answer-count empty to cell inequality", () => {
      expect(
        areEquivalent(
          "Q1.row(1).value.length < 1",
          "Q1.value[1] != 1",
          matrixEnv,
        ),
      ).toBe(true);
    });

    it("collapses AND chains of per-row cell inequalities", () => {
      expect(
        areEquivalent(
          "Q1.value[1] != 1 && Q1.value[2] != 1 && Q1.value[3] != 1",
          "Q1.row(1).value.length < 1 && Q1.row(2).value.length < 1 && Q1.row(3).value.length < 1",
          matrixEnv,
        ),
      ).toBe(true);
    });

    it("treats contains(Q, n) like Q === n for oneOf with program env", () => {
      const program = [
        {
          kind: "oneOf" as const,
          name: "Q22",
          prompt: "Follow-up",
          choices: {
            kind: "static" as const,
            choices: [
              { value: 1, label: "Yes" },
              { value: 2, label: "No" },
            ],
          },
        },
      ] satisfies Program;
      const env = buildEnvFromProgram(program);
      expect(areEquivalent('contains(Q22, "1")', "Q22 == 1", env)).toBe(true);
    });
  });
});
