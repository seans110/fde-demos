export type Align = "left" | "right";

/** Render rows as a plain-text table with a header rule. */
export function renderTable(headers: string[], rows: string[][], align: Align[]): string {
  const widths = headers.map((header, col) =>
    Math.max(header.length, ...rows.map((row) => (row[col] ?? "").length)),
  );
  const line = (cells: string[]): string =>
    cells
      .map((cell, col) => {
        const width = widths[col] ?? cell.length;
        return align[col] === "right" ? cell.padStart(width) : cell.padEnd(width);
      })
      .join("  ")
      .trimEnd();

  return [line(headers), widths.map((w) => "-".repeat(w)).join("  "), ...rows.map(line)].join("\n");
}
