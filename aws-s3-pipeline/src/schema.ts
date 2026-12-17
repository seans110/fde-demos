import { z } from "zod";

export const REQUIRED_COLUMNS = ["id", "asset_id", "opened_date", "type", "cost"] as const;

export const WORK_ORDER_TYPES = ["preventive", "corrective", "inspection", "emergency"] as const;

/** True when the string is YYYY-MM-DD and names a day that exists (no Feb 30). */
function isRealIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/**
 * Schema for one CSV row. Every input field is a string, as read from the file.
 * `today` (YYYY-MM-DD) is passed in so the "not in the future" rule is testable.
 */
export function makeWorkOrderSchema(today: string) {
  return z.object({
    id: z
      .string({ required_error: "is missing" })
      .min(1, "is missing")
      .regex(/^WO-\d+$/, "must look like WO-<digits>"),

    asset_id: z
      .string({ required_error: "is missing" })
      .min(1, "is missing")
      .regex(/^AST-\d+$/, "must look like AST-<digits>"),

    opened_date: z
      .string({ required_error: "is missing" })
      .min(1, "is missing")
      .refine(isRealIsoDate, "must be a real date in YYYY-MM-DD format")
      // ISO dates sort the same as text, so a string comparison is enough.
      .refine((value) => !isRealIsoDate(value) || value <= today, "must not be in the future"),

    type: z
      .string({ required_error: "is missing" })
      .min(1, "is missing")
      .transform((value) => value.toLowerCase())
      .pipe(
        z.enum(WORK_ORDER_TYPES, {
          errorMap: () => ({ message: `must be one of ${WORK_ORDER_TYPES.join(", ")}` }),
        }),
      ),

    cost: z
      .string({ required_error: "is missing" })
      .min(1, "is missing")
      .superRefine((value, ctx) => {
        if (!/^-?\d+(\.\d+)?$/.test(value)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: "must be a plain number" });
        } else if (value.startsWith("-")) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: "must not be negative" });
        } else if (/\.\d{3,}$/.test(value)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: "must have at most 2 decimal places" });
        }
      })
      .transform((value) => Number(value)),
  });
}

export type WorkOrder = z.infer<ReturnType<typeof makeWorkOrderSchema>>;
