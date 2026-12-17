import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { buildAlert, summarizeZone, type Alert, type ZoneSummary } from "./alerts.js";
import { fetchForecast, loadSampleForecast, WINDOW_HOURS } from "./forecast.js";
import { ConfigSchema, describeIssues, type Config, type Zone } from "./schema.js";
import { renderTable } from "./table.js";

const USAGE = `Usage: tsx src/cli.ts [--config zones.json] [--out alerts.json] [--dry-run]

  --config <path>  Zones config file (default: zones.json)
  --out <path>     Where to write the alerts file (default: alerts.json)
  --dry-run        Use the saved sample response instead of calling Open-Meteo
  --help           Show this message`;

type ZoneOutcome =
  | { ok: true; summary: ZoneSummary }
  | { ok: false; zone: Zone; error: string };

async function loadConfig(path: string): Promise<Config> {
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch (error) {
    throw new Error(`cannot read config ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error(`config ${path} is not valid JSON`);
  }
  const result = ConfigSchema.safeParse(json);
  if (!result.success) {
    throw new Error(`config ${path} is invalid: ${describeIssues(result.error)}`);
  }
  return result.data;
}

async function checkZone(zone: Zone, dryRun: boolean): Promise<ZoneOutcome> {
  try {
    const forecast = dryRun
      ? await loadSampleForecast()
      : await fetchForecast(zone, {
          onRetry: ({ attempt, delayMs, reason }) =>
            console.error(`  ${zone.name}: attempt ${attempt} failed (${reason}), retrying in ${delayMs} ms`),
        });
    return { ok: true, summary: summarizeZone(zone, forecast, WINDOW_HOURS) };
  } catch (error) {
    return { ok: false, zone, error: error instanceof Error ? error.message : String(error) };
  }
}

function tableFor(outcomes: ZoneOutcome[]): string {
  const rows = outcomes.map((outcome) => {
    if (!outcome.ok) {
      return [outcome.zone.name, "-", outcome.zone.overflow_threshold_inches.toFixed(2), "-", "ERROR"];
    }
    const { zone, totalInches, peakInches, exceedsThreshold } = outcome.summary;
    return [
      zone.name,
      totalInches.toFixed(2),
      zone.overflow_threshold_inches.toFixed(2),
      peakInches.toFixed(2),
      exceedsThreshold ? "ALERT" : "ok",
    ];
  });
  return renderTable(
    ["Zone", `${WINDOW_HOURS}h rain (in)`, "Threshold (in)", "Peak hour (in)", "Status"],
    rows,
    ["left", "right", "right", "right", "left"],
  );
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      config: { type: "string", default: "zones.json" },
      out: { type: "string", default: "alerts.json" },
      "dry-run": { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  const dryRun = values["dry-run"];

  const config = await loadConfig(values.config);
  console.log(
    dryRun
      ? `Dry run: using the saved sample response for all ${config.zones.length} zones (no network).`
      : `Fetching ${WINDOW_HOURS}-hour precipitation forecasts for ${config.zones.length} zones from Open-Meteo...`,
  );

  const outcomes = await Promise.all(config.zones.map((zone) => checkZone(zone, dryRun)));

  const alerts: Alert[] = [];
  const errors: { zone: string; error: string }[] = [];
  for (const outcome of outcomes) {
    if (!outcome.ok) errors.push({ zone: outcome.zone.name, error: outcome.error });
    else if (outcome.summary.exceedsThreshold) alerts.push(buildAlert(outcome.summary));
  }

  console.log(`\n${tableFor(outcomes)}\n`);
  for (const alert of alerts) console.log(`ALERT  ${alert.reason}`);
  for (const failure of errors) console.log(`ERROR  ${failure.zone}: ${failure.error}`);

  await writeFile(
    values.out,
    `${JSON.stringify(
      {
        generated_at: new Date().toISOString(),
        mode: dryRun ? "dry-run" : "live",
        window_hours: WINDOW_HOURS,
        zones_checked: outcomes.length,
        alerts,
        // A zone that could not be checked is not a zone that is safe.
        errors,
      },
      null,
      2,
    )}\n`,
  );
  console.log(
    `${alerts.length || errors.length ? "\n" : ""}${alerts.length} of ${outcomes.length} zones above threshold` +
      `${errors.length ? `, ${errors.length} could not be checked` : ""}. Wrote ${values.out}.`,
  );

  return errors.length > 0 ? 1 : 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(`rain-alerts: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  },
);
