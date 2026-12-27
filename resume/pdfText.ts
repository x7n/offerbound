type Run = { str: string; transform: number[]; width: number; hasEOL: boolean };

// PDF text order can interleave a sidebar with every experience line. Split
// only at a repeated wide gutter with a recognizable section on either side.
export function pageText(runs: Run[], width: number) {
  function render(lines: Run[][], join: (line: Run[]) => string) {
    const margin = lines.reduce((x, line) => Math.min(x, line[0]?.transform[4] ?? Infinity), Infinity);
    return lines.map((line) => {
      if (!line.length) return "";
      const indent = Math.min(32, Math.floor((line[0].transform[4] - margin) / 4));
      return " ".repeat(indent) + join(line);
    }).join("\n");
  }
  function fallback() {
    const lines: Run[][] = [[]];
    for (const run of runs) {
      if (run.str) lines[lines.length - 1].push(run);
      if (run.hasEOL) lines.push([]);
    }
    return render(lines, (line) => line.map((item) => item.str).join(""));
  }
  const rows = new Map<number, Run[]>();
  for (const run of runs) {
    if (!run.str.trim()) continue;
    const y = Math.round(run.transform[5] / 3);
    if (!rows.has(y)) rows.set(y, []);
    rows.get(y)!.push(run);
  }
  const sorted = [...rows.entries()]
    .sort(([a], [b]) => b - a)
    .map(([, items]) => items.sort((a, b) => a.transform[4] - b.transform[4]));
  const gutters: number[] = [];
  for (const row of sorted) {
    for (let i = 1; i < row.length; i++) {
      const x = row[i].transform[4];
      if (
        x > width * 0.2 &&
        x < width * 0.85 &&
        x - row[i - 1].transform[4] - row[i - 1].width > width * 0.09
      )
        gutters.push(Math.round(x / 5) * 5);
    }
  }
  const counts = new Map<number, number>();
  for (const x of gutters) counts.set(x, (counts.get(x) ?? 0) + 1);
  const split = [...counts].sort((a, b) => b[1] - a[1])[0];
  if (!split || split[1] < 3) return fallback();
  const right = (item: Run) => item.transform[4] >= split[0] - 3;
  const side = sorted.flat().filter(right);
  if (
    !side.some((r) =>
      /^(?:experience|education|skills|work history|summary|contact|professional experience|languages|projects)$/i.test(
        r.str.trim(),
      ),
    )
  )
    return fallback();
  function column(which: boolean) {
    const rows = sorted
      .map((row) => row.filter((item) => right(item) === which))
      .filter((row) => row.length);
    return render(rows, (row) => row.map((item) => item.str.trim()).join(" "));
  }
  return column(false) + "\n\n" + column(true);
}
