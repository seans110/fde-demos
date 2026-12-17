import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { fetchJsonWithRetry, type RetryOptions } from "./retry.js";
import { describeIssues, ForecastSchema, type Forecast, type Zone } from "./schema.js";

export const WINDOW_HOURS = 48;

export const SAMPLE_RESPONSE_PATH = fileURLToPath(
  new URL("../fixtures/sample-response.json", import.meta.url),
);

export function buildForecastUrl(zone: Zone): string {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", String(zone.lat));
  url.searchParams.set("longitude", String(zone.lon));
  url.searchParams.set("hourly", "precipitation");
  url.searchParams.set("forecast_hours", String(WINDOW_HOURS));
  url.searchParams.set("precipitation_unit", "inch");
  url.searchParams.set("timezone", "UTC");
  return url.toString();
}

/** Validate an untrusted payload. Throws with a readable message if it is not a forecast. */
export function parseForecast(payload: unknown): Forecast {
  const result = ForecastSchema.safeParse(payload);
  if (!result.success) {
    throw new Error(`forecast response failed validation: ${describeIssues(result.error)}`);
  }
  return result.data;
}

export async function fetchForecast(
  zone: Zone,
  retry: Partial<RetryOptions> = {},
): Promise<Forecast> {
  return parseForecast(await fetchJsonWithRetry(buildForecastUrl(zone), retry));
}

/** Offline stand-in for fetchForecast: the saved sample, run through the same validation. */
export async function loadSampleForecast(): Promise<Forecast> {
  const payload: unknown = JSON.parse(await readFile(SAMPLE_RESPONSE_PATH, "utf8"));
  return parseForecast(payload);
}
