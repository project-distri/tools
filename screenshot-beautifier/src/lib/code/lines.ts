/**
 * @fileoverview Highlighted Code Line Specification Parser & Formatter
 *
 * Converts between human-editable 1-based line highlight strings (e.g., `"2, 5-7"`)
 * and sorted deduplicated integer arrays (`[2, 5, 6, 7]`) stored in `CodeContent.highlight`
 * for the DistriDash Screenshot Beautifier code window renderer.
 */

/**
 * Parses a comma-separated list of 1-based line numbers and inclusive ranges
 * (e.g. `"2, 5-7, 10"`) into a sorted, deduplicated array of positive line indices.
 *
 * Invariants:
 * - Reversed ranges like `"7-5"` are normalized to `5..7`.
 * - Each individual range is capped at 200 lines above its start to prevent accidental
 *   memory spikes from huge typos (e.g., `"1-9999999"`).
 * - Non-integer, zero, or negative tokens are ignored.
 *
 * @param input - Raw user input string from the line-highlight text field.
 * @returns Sorted array of unique 1-based line numbers (`>= 1`).
 */
export function parseLineList(input: string): number[] {
  const out = new Set<number>();
  for (const part of input.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(trimmed);
    if (range) {
      const a = Number(range[1]);
      const b = Number(range[2]);
      const lo = Math.min(a, b);
      // Cap single-range expansion to 201 lines to avoid hanging on malformed numeric ranges.
      const hi = Math.min(Math.max(a, b), lo + 200);
      for (let i = lo; i <= hi; i++) if (i >= 1) out.add(i);
      continue;
    }
    const single = Number(trimmed);
    if (Number.isInteger(single) && single >= 1) out.add(single);
  }
  return Array.from(out).sort((a, b) => a - b);
}

/**
 * Formats an array of 1-based line numbers into compact human-readable notation,
 * collapsing consecutive runs into `"start-end"` ranges (e.g., `[2, 5, 6, 7]` -> `"2, 5-7"`).
 *
 * @param lines - Sequence of 1-based line indices (need not be sorted or unique).
 * @returns Formatted range string, or `""` when no valid positive integers are present.
 */
export function formatLineList(lines: readonly number[]): string {
  const sorted = Array.from(new Set(lines.filter((n) => Number.isInteger(n) && n >= 1))).sort(
    (a, b) => a - b,
  );
  if (!sorted.length) return "";
  const ranges: string[] = [];
  let start = sorted[0]!;
  let prev = sorted[0]!;
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i]!;
    if (cur === prev + 1) {
      prev = cur;
      continue;
    }
    ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
    start = cur;
    prev = cur;
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
  return ranges.join(", ");
}
