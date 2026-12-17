# ts-rain-alerts

A small TypeScript CLI that answers one question: **which of my zones is forecast to get more rain in the next 48 hours than it can handle?**

## What it does

1. Reads a config file of zones (`name`, `lat`, `lon`, `overflow_threshold_inches`).
2. For each zone, calls the free [Open-Meteo forecast API](https://open-meteo.com/en/docs) (no API key) for the next 48 hours of hourly precipitation, in inches.
3. Validates every response with [zod](https://zod.dev) before trusting it.
4. Retries with exponential backoff on network errors, timeouts, and 408/429/5xx responses, then gives up after 4 tries. Other 4xx responses fail at once, because asking again cannot fix a bad request.
5. Prints a table of every zone and writes `alerts.json` listing the zones above threshold, each with a plain-English reason.

A zone alerts when its 48-hour total is strictly above its threshold.

## How to run

Requires Node 20 or newer.

```bash
npm install
```

```bash
npm start
```

```bash
npm start -- --dry-run
```

```bash
npm test
```

| Flag | Default | Meaning |
| --- | --- | --- |
| `--config <path>` | `zones.json` | Zones config file |
| `--out <path>` | `alerts.json` | Where to write the alerts file |
| `--dry-run` | off | Skip the network and use `fixtures/sample-response.json` for every zone |

Exit codes: `0` all zones checked, `1` at least one zone could not be checked, `2` bad config or usage.

### Config

```json
{
  "zones": [
    { "name": "Indianapolis - White River", "lat": 39.7684, "lon": -86.1581, "overflow_threshold_inches": 1.5 }
  ]
}
```

### Example output (`--dry-run`)

```
Zone                        48h rain (in)  Threshold (in)  Peak hour (in)  Status
--------------------------  -------------  --------------  --------------  ------
Indianapolis - White River           2.20            1.50            0.42  ALERT
New Orleans - Lower 9th              2.20            2.00            0.42  ALERT
Miami - Brickell                     2.20            2.50            0.42  ok
Seattle - Duwamish                   2.20            3.00            0.42  ok
Hilo - Wailuku River                 2.20            4.00            0.42  ok

ALERT  Indianapolis - White River is forecast to get 2.20 in of rain over the next 48 hours, 0.70 in more than its 1.50 in overflow threshold. The heaviest hour is 0.42 in around 2026-12-17 20:00 UTC.
```

`alerts.json`:

```json
{
  "generated_at": "2026-12-17T19:56:40.614Z",
  "mode": "dry-run",
  "window_hours": 48,
  "zones_checked": 5,
  "alerts": [
    {
      "zone": "Indianapolis - White River",
      "lat": 39.7684,
      "lon": -86.1581,
      "forecast_total_inches": 2.2,
      "overflow_threshold_inches": 1.5,
      "excess_inches": 0.7,
      "peak_hour_inches": 0.42,
      "peak_hour_utc": "2026-12-17T20:00",
      "reason": "Indianapolis - White River is forecast to get 2.20 in of rain over the next 48 hours, 0.70 in more than its 1.50 in overflow threshold. The heaviest hour is 0.42 in around 2026-12-17 20:00 UTC."
    }
  ],
  "errors": []
}
```

### About the dry-run sample

`fixtures/sample-response.json` has the same shape as a real Open-Meteo response, but its rainfall values are a made-up storm (2.20 in total) so that the dry run always shows both alerting and non-alerting zones. Every zone gets the same sample, so only the thresholds differ. It goes through the same validation and threshold code as a live response.

## Why it matters

Sewer and stormwater overflows are cheap to prepare for and expensive to react to. A crew that knows a day ahead which basins are likely to overflow can clear inlets, stage pumps, and warn residents. This tool turns a public forecast into that short list.

The parts that make it safe to rely on:

- **It does not trust the API.** A response that is malformed, or in millimetres instead of inches, is rejected rather than compared against inch thresholds and reported as "ok".
- **A zone it could not check is never reported as safe.** Failures show as `ERROR` in the table, are listed under `errors` in `alerts.json`, and make the process exit non-zero so a scheduler notices.
- **Missing forecast hours are called out** in the alert reason instead of being counted as dry.
- **Transient failures do not page anyone.** Retries with backoff absorb a flaky network; a hard failure stops after a fixed number of tries.
- **It runs offline.** `--dry-run` lets you demo, test, or develop without a network.

## Layout

```
src/cli.ts        argument parsing, orchestration, output
src/schema.ts     zod schemas for the config and the API response
src/forecast.ts   builds the Open-Meteo URL, fetches and validates
src/retry.ts      fetch with exponential backoff
src/alerts.ts     threshold logic and alert wording
src/table.ts      plain-text table
tests/            vitest: schema, threshold logic, retry (mocked fetch)
fixtures/         saved sample response for --dry-run
zones.json        example config
```

## Limits

- The threshold is compared with the 48-hour rain total only. It does not model soil saturation, snowmelt, tides, or how fast the rain falls.
- A point forecast at one lat/lon stands in for the whole zone.
- Times are UTC.
