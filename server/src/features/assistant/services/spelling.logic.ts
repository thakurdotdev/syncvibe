// Bound the comparison to two edits, and fewer for short names.
export function closeSpelling(a: string, b: string) {
  const maxChanges = Math.min(2, Math.floor(a.length / 4));
  if (!maxChanges || Math.abs(a.length - b.length) > maxChanges) return false;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]!;
      row[j] = Math.min(row[j - 1]! + 1, above + 1, diagonal + Number(a[i - 1] !== b[j - 1]));
      diagonal = above;
    }
  }
  return row[b.length]! <= maxChanges;
}
