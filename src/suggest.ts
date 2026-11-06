export function editDistance(left: string, right: string): number {
  const rows = left.length + 1;
  const cols = right.length + 1;
  const matrix: number[] = Array.from({ length: rows * cols }, () => 0);
  const at = (row: number, col: number): number => matrix[row * cols + col] ?? 0;
  for (let row = 0; row < rows; row += 1) matrix[row * cols] = row;
  for (let col = 0; col < cols; col += 1) matrix[col] = col;
  for (let row = 1; row < rows; row += 1) {
    for (let col = 1; col < cols; col += 1) {
      const cost = left[row - 1] === right[col - 1] ? 0 : 1;
      matrix[row * cols + col] = Math.min(
        at(row - 1, col) + 1,
        at(row, col - 1) + 1,
        at(row - 1, col - 1) + cost
      );
    }
  }
  return at(rows - 1, cols - 1);
}

const normalize = (value: string): string =>
  value.trim().toLowerCase().replace(/-/g, '_');

/** Closest candidate names, preferring substring matches before edit distance. */
export function closestNames(
  value: string,
  candidates: readonly string[],
  limit = 5
): string[] {
  const target = normalize(value);
  const substring = candidates.filter((candidate) => {
    const normalized = normalize(candidate);
    return normalized.includes(target) || target.includes(normalized);
  });
  if (substring.length > 0) return substring.slice(0, limit);

  const threshold = Math.max(2, Math.floor(target.length / 3));
  return candidates
    .map((candidate) => ({
      candidate,
      distance: editDistance(target, normalize(candidate)),
    }))
    .filter((entry) => entry.distance <= threshold)
    .sort((left, right) => left.distance - right.distance)
    .slice(0, limit)
    .map((entry) => entry.candidate);
}
