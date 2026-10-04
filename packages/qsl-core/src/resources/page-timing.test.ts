import { describe, expect, it } from "vitest";
import {
  PageOutputSchema,
  startPageVisit,
  finalizePageVisit,
  pageTimingOutput,
} from "./page-timing.ts";

describe("server-inferred page timing reference helpers", () => {
  it("distinguishes absent, known zero, fractional elapsed and frozen final output", () => {
    expect(pageTimingOutput(null, 1000).telemetry.elapsedSeconds).toBeNull();
    const visit = startPageVisit("first", 1000);
    expect(pageTimingOutput(visit, 1000).telemetry.elapsedSeconds).toBe(0);
    expect(pageTimingOutput(visit, 2250).telemetry.elapsedSeconds).toBe(1.25);
    const final = finalizePageVisit(visit, 3500);
    expect(pageTimingOutput(final, 9000).telemetry.elapsedSeconds).toBe(2.5);
    expect(finalizePageVisit(final, 10000)).toBe(final);
    expect(visit.finalizedAtMs).toBeNull();
    expect(finalizePageVisit(visit, 1000).finalizedAtMs).toBe(1000);
  });
  it("preserves retry, validation error and resume time; revisits start anew", () => {
    const visit = startPageVisit("first", 1000);
    for (const time of [2000, 3000, 60000]) {
      const resumed = startPageVisit("first", time, visit);
      expect(resumed).toBe(visit);
      expect(pageTimingOutput(resumed, time).telemetry.elapsedSeconds).toBe(
        (time - 1000) / 1000,
      );
    }
    const final = finalizePageVisit(visit, 61000);
    expect(startPageVisit("first", 62000, final)).toBe(final);
    const revisit = startPageVisit("second", 70000, final);
    expect(pageTimingOutput(revisit, 70000).telemetry.elapsedSeconds).toBe(0);
    expect(pageTimingOutput(final, 70000).telemetry.elapsedSeconds).toBe(60);
  });
  it("rejects invalid clocks, negative intervals, overflow and missing identity", () => {
    const visit = startPageVisit("first", 1000);
    for (const time of [NaN, Infinity, -Infinity]) {
      expect(() => startPageVisit("first", time)).toThrow();
      expect(() => pageTimingOutput(visit, time)).toThrow();
      expect(() => finalizePageVisit(visit, time)).toThrow();
    }
    expect(() => startPageVisit("", 0)).toThrow();
    expect(() => pageTimingOutput(visit, 999)).toThrow();
    expect(() => finalizePageVisit(visit, 999)).toThrow();
    expect(() =>
      pageTimingOutput(
        startPageVisit("x", -Number.MAX_VALUE),
        Number.MAX_VALUE,
      ),
    ).toThrow();
  });
  it("owns a strict nullable finite nonnegative numeric snapshot", () => {
    for (const elapsedSeconds of [null, 0, 0.001, 999999])
      expect(
        PageOutputSchema.safeParse({ telemetry: { elapsedSeconds } }).success,
      ).toBe(true);
    for (const elapsedSeconds of [-1, NaN, Infinity, "1", undefined])
      expect(
        PageOutputSchema.safeParse({ telemetry: { elapsedSeconds } }).success,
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
