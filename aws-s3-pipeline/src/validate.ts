import { parse } from "csv-parse/sync";
import { makeWorkOrderSchema, REQUIRED_COLUMNS, type WorkOrder } from "./schema";

export const MAX_EXAMPLES_PER_REASON = 5;

export interface ReasonExample {
  /** Line number in the source file (the header is line 1). */
  line: number;
  /** The row as it appeared in the file, keyed by column name. */
  row: Record<string, string>;
}

export interface Reason {
  /** Column the problem is in, or "row" when the whole row is malformed. */
  field: string;
  reason: string;
  count: number;
  examples: ReasonExample[];
}

export interface QualitySummary {
  /** "rejected_file" means the file could not be read as work orders at all. */
  status: "processed" | "rejected_file";
  file_error?: string;
  rows_read: number;
  rows_accepted: number;
  rows_rejected: number;
  /** Sorted by count, highest first. One row can appear under several reasons. */
  reasons: Reason[];
}

export interface ValidationResult {
  cleanRows: WorkOrder[];
  summary: QualitySummary;
}

export interface ValidateOptions {
  /** YYYY-MM-DD. Defaults to the current UTC date. */
  today?: string;
}

interface ParsedRecord {
  record: string[];
  info: { lines: number };
}

function rejectedFile(message: string): ValidationResult {
  return {
    cleanRows: [],
    summary: {
      status: "rejected_file",
      file_error: message,
      rows_read: 0,
      rows_accepted: 0,
      rows_rejected: 0,
      reasons: [],
    },
  };
}

/** Validate the text of a work-order CSV. Pure: no AWS calls, no clock unless `today` is omitted. */
export function validateCsv(csvText: string, options: ValidateOptions = {}): ValidationResult {
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const schema = makeWorkOrderSchema(today);

  let records: ParsedRecord[];
  try {
    records = parse(csvText, {
      bom: true,
      info: true,
      trim: true,
      skip_empty_lines: true,
      relax_column_count: true,
    }) as ParsedRecord[];
  } catch (error) {
    return rejectedFile(`CSV could not be parsed: ${(error as Error).message}`);
  }

  const headerRecord = records[0];
  if (!headerRecord) return rejectedFile("File is empty");

  const header = headerRecord.record.map((name) => name.toLowerCase());
  const missing = REQUIRED_COLUMNS.filter((column) => !header.includes(column));
  if (missing.length > 0) {
    return rejectedFile(`Header is missing required column(s): ${missing.join(", ")}`);
  }

  const cleanRows: WorkOrder[] = [];
  const reasons = new Map<string, Reason>();
  const acceptedIds = new Set<string>();
  let rowsRejected = 0;

  const addReason = (field: string, reason: string, example: ReasonExample) => {
    const key = `${field}\u0000${reason}`;
    let entry = reasons.get(key);
    if (!entry) {
      entry = { field, reason, count: 0, examples: [] };
      reasons.set(key, entry);
    }
    entry.count += 1;
    if (entry.examples.length < MAX_EXAMPLES_PER_REASON) entry.examples.push(example);
  };

  const dataRecords = records.slice(1);
  for (const { record, info } of dataRecords) {
    const row: Record<string, string> = {};
    header.forEach((name, index) => {
      row[name] = record[index] ?? "";
    });
    const example: ReasonExample = { line: info.lines, row };

    if (record.length !== header.length) {
      addReason("row", `expected ${header.length} columns, found ${record.length}`, example);
      rowsRejected += 1;
      continue;
    }

    const result = schema.safeParse(row);
    if (!result.success) {
      // Report one problem per field so a single bad value is not counted twice.
      const seenFields = new Set<string>();
      for (const issue of result.error.issues) {
        const field = String(issue.path[0] ?? "row");
        if (seenFields.has(field)) continue;
        seenFields.add(field);
        addReason(field, issue.message, example);
      }
      rowsRejected += 1;
      continue;
    }

    if (acceptedIds.has(result.data.id)) {
      addReason("id", "duplicates an earlier row in this file", example);
      rowsRejected += 1;
      continue;
    }

    acceptedIds.add(result.data.id);
    cleanRows.push(result.data);
  }

  return {
    cleanRows,
    summary: {
      status: "processed",
      rows_read: dataRecords.length,
      rows_accepted: cleanRows.length,
      rows_rejected: rowsRejected,
      reasons: [...reasons.values()].sort((a, b) => b.count - a.count),
    },
  };
}

/** One JSON object per line, with a trailing newline when there is at least one row. */
export function toJsonLines(rows: readonly unknown[]): string {
  return rows.map((row) => `${JSON.stringify(row)}\n`).join("");
}
