import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseForecast, SAMPLE_RESPONSE_PATH } from "../src/forecast.js";
import { ConfigSchema, ForecastSchema } from "../src/schema.js";

const good = {
  latitude: 39.75,
  longitude: -86.125,
  hourly_units: { time: "iso8601", precipitation: "inch" },
  hourly: { time: ["2026-12-17T00:00", "2026-12-17T01:00"], precipitation: [0.1, null] },
};

describe("ForecastSchema", () => {
  it("accepts a well-formed response, including null hours", () => {
    expect(ForecastSchema.safeParse(good).success).toBe(true);
  });

  it("accepts the saved sample response used by --dry-run", () => {
    const sample: unknown = JSON.parse(readFileSync(SAMPLE_RESPONSE_PATH, "utf8"));
    expect(parseForecast(sample).hourly.precipitation).toHaveLength(48);
  });

  it("rejects a response with no hourly block", () => {
    expect(ForecastSchema.safeParse({ latitude: 1, longitude: 2 }).success).toBe(false);
  });

  it("rejects precipitation given as strings", () => {
    const bad = { ...good, hourly: { ...good.hourly, precipitation: ["0.1", "0.2"] } };
    expect(ForecastSchema.safeParse(bad).success).toBe(false);
  });

  it("rejects negative precipitation", () => {
    const bad = { ...good, hourly: { ...good.hourly, precipitation: [0.1, -0.2] } };
    expect(ForecastSchema.safeParse(bad).success).toBe(false);
  });

  it("rejects a response in millimetres", () => {
    const bad = { ...good, hourly_units: { time: "iso8601", precipitation: "mm" } };
    expect(ForecastSchema.safeParse(bad).success).toBe(false);
  });

  it("rejects mismatched time and precipitation lengths", () => {
    const bad = { ...good, hourly: { ...good.hourly, precipitation: [0.1] } };
    expect(ForecastSchema.safeParse(bad).success).toBe(false);
  });

  it("parseForecast names the offending field", () => {
    const bad = { ...good, hourly: { ...good.hourly, precipitation: [0.1, "wet"] } };
    expect(() => parseForecast(bad)).toThrow(/failed validation: hourly\.precipitation\.1/);
  });

  it("rejects an API error body", () => {
    expect(() => parseForecast({ error: true, reason: "Latitude must be in range" })).toThrow(
      /failed validation/,
    );
  });
});

describe("ConfigSchema", () => {
  it("rejects an out-of-range latitude and a non-positive threshold", () => {
    const zone = { name: "A", lat: 10, lon: 10, overflow_threshold_inches: 1 };
    expect(ConfigSchema.safeParse({ zones: [zone] }).success).toBe(true);
    expect(ConfigSchema.safeParse({ zones: [{ ...zone, lat: 91 }] }).success).toBe(false);
    expect(ConfigSchema.safeParse({ zones: [{ ...zone, overflow_threshold_inches: 0 }] }).success).toBe(false);
    expect(ConfigSchema.safeParse({ zones: [] }).success).toBe(false);
  });
});
