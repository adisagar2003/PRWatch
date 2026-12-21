const day = 86_400_000;
export const utcDay = (date) => Math.floor(Date.parse(date) / day);

function median(values) {
  if (!values.length) return null;
  const ordered = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(ordered.length / 2);
  return Math.round((ordered[mid] + ordered[Math.floor((ordered.length - 1) / 2)]) / 2);
}

// Dates and comparisons use the same UTC calendar even across local DST changes.
export function period(merges, at, days, offset, reviewWait, projects) {
  const first = utcDay(at) - offset - days + 1;
  const rows = Array.from({ length: days }, (_, i) => ({
    at: (first + i) * day,
    n: projects.map(() => 0),
    total: 0,
    duration: [],
  }));
  const byRepo = projects.map(() => 0);
  for (const p of merges) {
    const row = rows[utcDay(p.merged) - first];
    if (!row) continue;
    const bucket = projects.indexOf(p.repo);
    const i = bucket < 0 ? projects.length - 1 : bucket;
    row.n[i]++;
    byRepo[i]++;
    row.total++;
    const end = Date.parse(reviewWait ? p.review : p.merged);
    const minutes = (end - Date.parse(p.created)) / 60000;
    if (minutes >= 0 && end <= Date.parse(p.merged)) row.duration.push(minutes);
  }
  return {
    rows: rows.map((row) => ({ ...row, med: median(row.duration) })),
    total: rows.reduce((sum, row) => sum + row.total, 0),
    med: median(rows.flatMap((row) => row.duration)),
    byRepo,
  };
}
