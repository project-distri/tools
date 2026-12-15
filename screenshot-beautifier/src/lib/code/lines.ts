/**
 * Parse and format 1-based highlighted line specifications ("2, 5-7" -> [2,5,6,7]).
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
      const hi = Math.min(Math.max(a, b), lo + 200);
      for (let i = lo; i <= hi; i++) if (i >= 1) out.add(i);
      continue;
    }
    const single = Number(trimmed);
    if (Number.isInteger(single) && single >= 1) out.add(single);
  }
  return Array.from(out).sort((a, b) => a - b);
}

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
