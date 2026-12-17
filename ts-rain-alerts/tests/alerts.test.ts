import { describe, expect, it } from "vitest";
import { buildAlert, exceedsThreshold, summarizeZone } from "../src/alerts.js";
import type { Forecast, Zone } from "../src/schema.js";

const zone = (threshold: number): Zone => ({
  name: "Test Creek",
  lat: 40,
  lon: -86,
  overflow_threshold_inches: threshold,
});

const forecast = (precipitation: (number | null)[]): Forecast => ({
  latitude: 40,
  longitude: -86,
  hourly_units: { precipitation: "inch" },
  hourly: {
    time: precipitation.map((_, h) => `2026-12-17T${String(h % 24).padStart(2, "0")}:00`),
    precipitation,
  },
});

describe("exceedsThreshold", () => {
  it("is true only when strictly above", () => {
    expect(exceedsThreshold(2.01, 2)).toBe(true);
    expect(exceedsThreshold(2, 2)).toBe(false);
    expect(exceedsThreshold(1.99, 2)).toBe(false);
  });

  it("ignores floating-point noise at the boundary", () => {
    expect(0.1 + 0.2).toBeGreaterThan(0.3); // the trap
    expect(exceedsThreshold(0.1 + 0.2, 0.3)).toBe(false);
  });
});

describe("summarizeZone", () => {
  it("sums the hours and flags a zone above its threshold", () => {
    const summary = summarizeZone(zone(1), forecast([0.5, 0.25, 0.75, 0]), 48);
    expect(summary.totalInches).toBe(1.5);
    expect(summary.exceedsThreshold).toBe(true);
    expect(summary.peakInches).toBe(0.75);
    expect(summary.peakTime).toBe("2026-12-17T02:00");
  });

  it("does not flag a zone exactly at its threshold", () => {
    const summary = summarizeZone(zone(0.3), forecast([0.1, 0.1, 0.1]), 48);
    expect(summary.totalInches).toBe(0.3);
    expect(summary.exceedsThreshold).toBe(false);
  });

  it("only counts hours inside the window", () => {
    const summary = summarizeZone(zone(1), forecast([0.5, 0.4, 5, 5]), 2);
    expect(summary.hours).toBe(2);
    expect(summary.totalInches).toBe(0.9);
    expect(summary.exceedsThreshold).toBe(false);
  });

  it("counts null hours as missing rather than as zero rain it is sure of", () => {
    const summary = summarizeZone(zone(1), forecast([0.5, null, null]), 48);
    expect(summary.totalInches).toBe(0.5);
    expect(summary.missingHours).toBe(2);
  });

  it("handles a completely dry forecast", () => {
    const summary = summarizeZone(zone(1), forecast([0, 0, 0]), 48);
    expect(summary.totalInches).toBe(0);
    expect(summary.peakTime).toBeNull();
    expect(summary.exceedsThreshold).toBe(false);
  });
});

describe("buildAlert", () => {
  it("explains the alert in plain English", () => {
    const alert = buildAlert(summarizeZone(zone(1), forecast([0.5, 0.25, 0.75, null]), 48));
    expect(alert.excess_inches).toBe(0.5);
    expect(alert.reason).toBe(
      "Test Creek is forecast to get 1.50 in of rain over the next 4 hours, " +
        "0.50 in more than its 1.00 in overflow threshold. " +
        "The heaviest hour is 0.75 in around 2026-12-17 02:00 UTC. " +
        "1 of those hours had no forecast data, so the real total may be higher.",
    );
  });
});
