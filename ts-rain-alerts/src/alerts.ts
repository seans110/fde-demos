import type { Forecast, Zone } from "./schema.js";

export interface ZoneSummary {
  zone: Zone;
  /** Hours of forecast actually summed (at most the window). */
  hours: number;
  /** Hours in the window the API returned no value for. */
  missingHours: number;
  totalInches: number;
  peakInches: number;
  peakTime: string | null;
  exceedsThreshold: boolean;
}

export interface Alert {
  zone: string;
  lat: number;
  lon: number;
  forecast_total_inches: number;
  overflow_threshold_inches: number;
  excess_inches: number;
  peak_hour_inches: number;
  peak_hour_utc: string | null;
  reason: string;
}

/** Round to thousandths so float noise (0.1 * 3 = 0.30000000000000004) can't trip an alert. */
function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

const inches = (value: number): string => `${value.toFixed(2)} in`;

/** A zone alerts only when the forecast total is strictly above its threshold. */
export function exceedsThreshold(totalInches: number, thresholdInches: number): boolean {
  return round3(totalInches) > round3(thresholdInches);
}

export function summarizeZone(zone: Zone, forecast: Forecast, windowHours: number): ZoneSummary {
  const values = forecast.hourly.precipitation.slice(0, windowHours);
  let total = 0;
  let missingHours = 0;
  let peakInches = 0;
  let peakTime: string | null = null;

  values.forEach((value, index) => {
    if (value === null) {
      missingHours++;
      return;
    }
    total += value;
    if (value > peakInches) {
      peakInches = value;
      peakTime = forecast.hourly.time[index] ?? null;
    }
  });

  const totalInches = round3(total);
  return {
    zone,
    hours: values.length,
    missingHours,
    totalInches,
    peakInches,
    peakTime,
    exceedsThreshold: exceedsThreshold(totalInches, zone.overflow_threshold_inches),
  };
}

export function buildAlert(summary: ZoneSummary): Alert {
  const { zone, totalInches, peakInches, peakTime, hours, missingHours } = summary;
  const excess = round3(totalInches - zone.overflow_threshold_inches);

  let reason =
    `${zone.name} is forecast to get ${inches(totalInches)} of rain over the next ${hours} hours, ` +
    `${inches(excess)} more than its ${inches(zone.overflow_threshold_inches)} overflow threshold.`;
  if (peakTime !== null) {
    reason += ` The heaviest hour is ${inches(peakInches)} around ${peakTime.replace("T", " ")} UTC.`;
  }
  if (missingHours > 0) {
    reason += ` ${missingHours} of those hours had no forecast data, so the real total may be higher.`;
  }

  return {
    zone: zone.name,
    lat: zone.lat,
    lon: zone.lon,
    forecast_total_inches: totalInches,
    overflow_threshold_inches: zone.overflow_threshold_inches,
    excess_inches: excess,
    peak_hour_inches: peakInches,
    peak_hour_utc: peakTime,
    reason,
  };
}
