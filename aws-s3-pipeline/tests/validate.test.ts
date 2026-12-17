import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { makeWorkOrderSchema } from "../src/schema";
import { MAX_EXAMPLES_PER_REASON, toJsonLines, validateCsv } from "../src/validate";

const TODAY = "2026-12-17";
const HEADER = "id,asset_id,opened_date,type,cost";
const GOOD_ROW = { id: "WO-1", asset_id: "AST-9", opened_date: "2026-09-02", type: "preventive", cost: "12.50" };

const csv = (...rows: string[]) => [HEADER, ...rows].join("\n");
const run = (text: string) => validateCsv(text, { today: TODAY });

/** Validate one row that differs from GOOD_ROW and return its single rejection. */
function rejectionFor(overrides: Partial<typeof GOOD_ROW>) {
  const row = { ...GOOD_ROW, ...overrides };
  const { cleanRows, summary } = run(csv(Object.values(row).join(",")));
  expect(cleanRows).toHaveLength(0);
  expect(summary.reasons).toHaveLength(1);
  return summary.reasons[0]!;
}

describe("work order schema", () => {
  const schema = makeWorkOrderSchema(TODAY);

  it("accepts a valid row and converts cost to a number", () => {
    expect(schema.parse(GOOD_ROW)).toEqual({ ...GOOD_ROW, cost: 12.5 });
  });

  it("lowercases type", () => {
    expect(schema.parse({ ...GOOD_ROW, type: "Emergency" }).type).toBe("emergency");
  });

  it("accepts a cost of zero and an opened_date of today", () => {
    const parsed = schema.parse({ ...GOOD_ROW, cost: "0", opened_date: TODAY });
    expect(parsed.cost).toBe(0);
  });
});

describe("row rejections", () => {
  it.each([
    [{ id: "1001" }, "id", "must look like WO-<digits>"],
    [{ id: "" }, "id", "is missing"],
    [{ asset_id: "" }, "asset_id", "is missing"],
    [{ asset_id: "PUMP-7" }, "asset_id", "must look like AST-<digits>"],
    [{ opened_date: "2026-13-45" }, "opened_date", "must be a real date in YYYY-MM-DD format"],
    [{ opened_date: "2026-02-30" }, "opened_date", "must be a real date in YYYY-MM-DD format"],
    [{ opened_date: "09/02/2026" }, "opened_date", "must be a real date in YYYY-MM-DD format"],
    [{ opened_date: "2026-12-18" }, "opened_date", "must not be in the future"],
    [{ type: "upgrade" }, "type", "must be one of preventive, corrective, inspection, emergency"],
    [{ cost: "-250.00" }, "cost", "must not be negative"],
    [{ cost: "abc" }, "cost", "must be a plain number"],
    [{ cost: "$40" }, "cost", "must be a plain number"],
    [{ cost: "10.999" }, "cost", "must have at most 2 decimal places"],
    [{ cost: "" }, "cost", "is missing"],
  ])("%j -> %s %s", (overrides, field, reason) => {
    const rejection = rejectionFor(overrides);
    expect(rejection.field).toBe(field);
    expect(rejection.reason).toBe(reason);
    expect(rejection.count).toBe(1);
  });

  it("rejects a later row that repeats an accepted id and keeps the first", () => {
    const { cleanRows, summary } = run(
      csv("WO-1,AST-9,2026-09-02,preventive,10", "WO-1,AST-8,2026-09-03,corrective,20"),
    );
    expect(cleanRows).toEqual([
      { id: "WO-1", asset_id: "AST-9", opened_date: "2026-09-02", type: "preventive", cost: 10 },
    ]);
    expect(summary.reasons[0]).toMatchObject({ field: "id", reason: "duplicates an earlier row in this file" });
  });

  it("does not treat an id as taken when the first row using it was rejected", () => {
    const { cleanRows } = run(csv("WO-1,AST-9,2026-09-02,preventive,-1", "WO-1,AST-9,2026-09-02,preventive,1"));
    expect(cleanRows).toHaveLength(1);
  });

  it("counts a row once but lists every bad field", () => {
    const { summary } = run(csv("WO-1,,2026-09-02,upgrade,-5"));
    expect(summary.rows_rejected).toBe(1);
    expect(summary.reasons.map((reason) => reason.field).sort()).toEqual(["asset_id", "cost", "type"]);
  });

  it("rejects rows with the wrong number of columns", () => {
    const { summary } = run(csv("WO-1,AST-9,2026-09-02,preventive", "WO-2,AST-9,2026-09-02,preventive,1,extra"));
    expect(summary.rows_rejected).toBe(2);
    expect(summary.reasons.map((reason) => reason.reason).sort()).toEqual([
      "expected 5 columns, found 4",
      "expected 5 columns, found 6",
    ]);
  });
});

describe("report", () => {
  it("records the source line number and the raw row in examples", () => {
    const { summary } = run(csv("WO-1,AST-9,2026-09-02,preventive,10", "WO-2,AST-9,2026-09-02,preventive,-3"));
    expect(summary.reasons[0]!.examples).toEqual([
      {
        line: 3,
        row: { id: "WO-2", asset_id: "AST-9", opened_date: "2026-09-02", type: "preventive", cost: "-3" },
      },
    ]);
  });

  it("caps examples per reason but keeps counting", () => {
    const rows = Array.from({ length: 8 }, (_, i) => `WO-${i},AST-9,2026-09-02,preventive,-1`);
    const { summary } = run(csv(...rows));
    expect(summary.reasons[0]!.count).toBe(8);
    expect(summary.reasons[0]!.examples).toHaveLength(MAX_EXAMPLES_PER_REASON);
  });

  it("sorts reasons by count, highest first", () => {
    const { summary } = run(
      csv(
        "WO-1,AST-9,2026-09-02,upgrade,1",
        "WO-2,AST-9,2026-09-02,preventive,-1",
        "WO-3,AST-9,2026-09-02,preventive,-1",
      ),
    );
    expect(summary.reasons.map((reason) => reason.count)).toEqual([2, 1]);
  });

  it("handles quoted fields, a BOM, blank lines, CRLF and reordered or extra columns", () => {
    const text = '﻿cost,type,opened_date,asset_id,id,notes\r\n\r\n"1,5",preventive,2026-09-02,AST-9,WO-1,"a, b"\r\n10,inspection,2026-09-02,AST-9,WO-2,ok\r\n';
    const { cleanRows, summary } = run(text);
    expect(summary).toMatchObject({ status: "processed", rows_read: 2, rows_accepted: 1, rows_rejected: 1 });
    expect(cleanRows).toEqual([
      { id: "WO-2", asset_id: "AST-9", opened_date: "2026-09-02", type: "inspection", cost: 10 },
    ]);
    expect(summary.reasons[0]).toMatchObject({ field: "cost", reason: "must be a plain number" });
  });
});

describe("file-level rejection", () => {
  it("rejects an empty file", () => {
    expect(run("").summary).toMatchObject({ status: "rejected_file", file_error: "File is empty", rows_read: 0 });
  });

  it("rejects a file whose header lacks required columns", () => {
    const { cleanRows, summary } = run("id,asset,opened_date,type\nWO-1,AST-9,2026-09-02,preventive");
    expect(cleanRows).toEqual([]);
    expect(summary.status).toBe("rejected_file");
    expect(summary.file_error).toBe("Header is missing required column(s): asset_id, cost");
  });

  it("rejects a file that is not parseable CSV", () => {
    const { summary } = run(`${HEADER}\nWO-1,"AST-9,2026-09-02,preventive,1`);
    expect(summary.status).toBe("rejected_file");
    expect(summary.file_error).toMatch(/^CSV could not be parsed: /);
  });

  it("processes a header-only file as zero rows", () => {
    expect(run(HEADER).summary).toMatchObject({ status: "processed", rows_read: 0, rows_accepted: 0 });
  });
});

describe("samples/work_orders.csv", () => {
  const text = readFileSync(join(__dirname, "..", "samples", "work_orders.csv"), "utf-8");
  const { cleanRows, summary } = run(text);

  it("accepts 7 of 12 rows", () => {
    expect(summary).toMatchObject({ status: "processed", rows_read: 12, rows_accepted: 7, rows_rejected: 5 });
    expect(cleanRows.map((row) => row.id)).toEqual([
      "WO-1001", "WO-1002", "WO-1003", "WO-1008", "WO-1009", "WO-1010", "WO-1011",
    ]);
  });

  it("reports one reason per bad row, with its line number", () => {
    const byField = Object.fromEntries(summary.reasons.map((r) => [r.field, [r.reason, r.examples[0]!.line]]));
    expect(byField).toEqual({
      opened_date: ["must be a real date in YYYY-MM-DD format", 5],
      cost: ["must not be negative", 6],
      type: ["must be one of preventive, corrective, inspection, emergency", 7],
      asset_id: ["is missing", 8],
      id: ["duplicates an earlier row in this file", 9],
    });
  });

  it("produces one JSON object per line", () => {
    const lines = toJsonLines(cleanRows).trimEnd().split("\n");
    expect(lines).toHaveLength(7);
    expect(JSON.parse(lines[3]!)).toEqual({
      id: "WO-1008", asset_id: "AST-206", opened_date: "2026-09-18", type: "emergency", cost: 1830.75,
    });
  });
});
