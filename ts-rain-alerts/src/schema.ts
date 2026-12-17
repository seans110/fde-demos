import { z } from "zod";

export const ZoneSchema = z.object({
  name: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  overflow_threshold_inches: z.number().positive(),
});

export const ConfigSchema = z.object({
  zones: z.array(ZoneSchema).min(1),
});

/**
 * The slice of the Open-Meteo forecast response this tool depends on.
 * The unit is pinned to "inch": if the API ever answered in millimetres,
 * comparing against inch thresholds would be silently wrong by 25x.
 */
export const ForecastSchema = z
  .object({
    latitude: z.number(),
    longitude: z.number(),
    hourly_units: z.object({
      precipitation: z.literal("inch"),
    }),
    hourly: z.object({
      time: z.array(z.string()).min(1),
      // Open-Meteo uses null for hours it has no model data for.
      precipitation: z.array(z.number().nonnegative().nullable()),
    }),
  })
  .refine((f) => f.hourly.time.length === f.hourly.precipitation.length, {
    message: "hourly.time and hourly.precipitation must be the same length",
    path: ["hourly", "precipitation"],
  });

export type Zone = z.infer<typeof ZoneSchema>;
export type Config = z.infer<typeof ConfigSchema>;
export type Forecast = z.infer<typeof ForecastSchema>;

/** One line per problem, e.g. "hourly.precipitation.3: expected number". */
export function describeIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("; ");
}
