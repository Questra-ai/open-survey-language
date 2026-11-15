import { describe, expect, it } from "vitest";
import {
  PageOutputSchema,
  startPageVisit,
  finalizePageVisit,
  pageTimingOutput,
} from "./page-timing.ts";

describe("server-inferred page timing reference helpers", () => {
  it("exposes a stable declared identity before, during and after visits", () => {
    const page = { kind: "page" as const, name: "Intro" };
    const first = startPageVisit("visit-1", 1000);
    const final = finalizePageVisit(first, 2000);
    for (const visit of [null, first, final, startPageVisit("visit-2", 3000)]) {
      const output = pageTimingOutput(page, visit, 4000);
      expect(output.id).toBe("Intro");
      expect(PageOutputSchema.safeParse(output).success).toBe(true);
    }
    expect(pageTimingOutput(page, null, 0)).toEqual({
      id: "Intro",
      telemetry: { elapsedSeconds: null },
    });
    expect(
      PageOutputSchema.safeParse({ id: "", telemetry: { elapsedSeconds: 0 } })
        .success,
    ).toBe(false);
  });
  it("distinguishes absent, known zero, fractional elapsed and frozen final output", () => {
    expect(
      pageTimingOutput({ kind: "page", name: "Intro" }, null, 1000).telemetry
        .elapsedSeconds,
    ).toBeNull();
    const visit = startPageVisit("first", 1000);
    expect(
      pageTimingOutput({ kind: "page", name: "Intro" }, visit, 1000).telemetry
        .elapsedSeconds,
    ).toBe(0);
    expect(
      pageTimingOutput({ kind: "page", name: "Intro" }, visit, 2250).telemetry
        .elapsedSeconds,
    ).toBe(1.25);
    const final = finalizePageVisit(visit, 3500);
    expect(
      pageTimingOutput({ kind: "page", name: "Intro" }, final, 9000).telemetry
        .elapsedSeconds,
    ).toBe(2.5);
    expect(finalizePageVisit(final, 10000)).toBe(final);
    expect(visit.finalizedAtMs).toBeNull();
    expect(finalizePageVisit(visit, 1000).finalizedAtMs).toBe(1000);
  });
  it("preserves retry, validation error and resume time; revisits start anew", () => {
    const visit = startPageVisit("first", 1000);
    for (const time of [2000, 3000, 60000]) {
      const resumed = startPageVisit("first", time, visit);
      expect(resumed).toBe(visit);
      expect(
        pageTimingOutput({ kind: "page", name: "Intro" }, resumed, time)
          .telemetry.elapsedSeconds,
      ).toBe((time - 1000) / 1000);
    }
    const final = finalizePageVisit(visit, 61000);
    expect(startPageVisit("first", 62000, final)).toBe(final);
    const revisit = startPageVisit("second", 70000, final);
    expect(
      pageTimingOutput({ kind: "page", name: "Intro" }, revisit, 70000)
        .telemetry.elapsedSeconds,
    ).toBe(0);
    expect(
      pageTimingOutput({ kind: "page", name: "Intro" }, final, 70000).telemetry
        .elapsedSeconds,
    ).toBe(60);
  });
  it("rejects invalid clocks, negative intervals, overflow and missing identity", () => {
    const visit = startPageVisit("first", 1000);
    for (const time of [NaN, Infinity, -Infinity]) {
      expect(() => startPageVisit("first", time)).toThrow();
      expect(() =>
        pageTimingOutput({ kind: "page", name: "Intro" }, visit, time),
      ).toThrow();
      expect(() => finalizePageVisit(visit, time)).toThrow();
    }
    expect(() => startPageVisit("", 0)).toThrow();
    expect(() =>
      pageTimingOutput({ kind: "page", name: "Intro" }, visit, 999),
    ).toThrow();
    expect(() => finalizePageVisit(visit, 999)).toThrow();
    expect(() =>
      pageTimingOutput(
        { kind: "page", name: "Intro" },
        startPageVisit("x", -Number.MAX_VALUE),
        Number.MAX_VALUE,
      ),
    ).toThrow();
  });
  it("owns a strict nullable finite nonnegative numeric snapshot", () => {
    for (const elapsedSeconds of [null, 0, 0.001, 999999])
      expect(
        PageOutputSchema.safeParse({
          id: "Intro",
          telemetry: { elapsedSeconds },
        }).success,
      ).toBe(true);
    for (const elapsedSeconds of [-1, NaN, Infinity, "1", undefined])
      expect(
        PageOutputSchema.safeParse({
          id: "Intro",
          telemetry: { elapsedSeconds },
        }).success,
      ).toBe(false);
    for (const value of [
      {},
      { telemetry: null },
      { telemetry: { elapsedSeconds: 0, focus: 1 } },
      { telemetry: { elapsedSeconds: 0 }, value: 1 },
    ])
      expect(PageOutputSchema.safeParse(value).success).toBe(false);
  });
});
