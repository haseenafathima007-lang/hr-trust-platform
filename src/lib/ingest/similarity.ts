/** String similarity helpers for header mapping and entity resolution. Pure functions. */

/** Standard Jaro-Winkler similarity (prefix scale 0.1, max prefix 4). Returns 0..1. */
export function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1;
  const s1 = Array.from(a);
  const s2 = Array.from(b);
  if (s1.length === 0 || s2.length === 0) return 0;

  const window = Math.max(
    0,
    Math.floor(Math.max(s1.length, s2.length) / 2) - 1,
  );
  const matched1 = new Array<boolean>(s1.length).fill(false);
  const matched2 = new Array<boolean>(s2.length).fill(false);
  let matches = 0;
  for (let i = 0; i < s1.length; i++) {
    const start = Math.max(0, i - window);
    const end = Math.min(i + window + 1, s2.length);
    for (let j = start; j < end; j++) {
      if (matched2[j] || s1[i] !== s2[j]) continue;
      matched1[i] = true;
      matched2[j] = true;
      matches++;
      break;
    }
  }
  if (matches === 0) return 0;

  let transpositions = 0;
  let k = 0;
  for (let i = 0; i < s1.length; i++) {
    if (!matched1[i]) continue;
    while (!matched2[k]) k++;
    if (s1[i] !== s2[k]) transpositions++;
    k++;
  }
  const m = matches;
  const jaro =
    (m / s1.length + m / s2.length + (m - transpositions / 2) / m) / 3;

  let prefix = 0;
  while (
    prefix < 4 &&
    prefix < s1.length &&
    prefix < s2.length &&
    s1[prefix] === s2[prefix]
  )
    prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

/** Below this token-level Jaro-Winkler, two full name tokens are treated as different names. */
export const NAME_TOKEN_MIN = 0.94;
/** Score for an initial ("K") aligned with a full token starting with that letter ("Kumar"). */
export const INITIAL_MATCH_SCORE = 0.9;

export function nameTokens(name: string): string[] {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[.,'`’_\-()/]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function tokenScore(x: string, y: string): number {
  const xInitial = Array.from(x).length === 1;
  const yInitial = Array.from(y).length === 1;
  if (xInitial && yInitial) return x === y ? 1 : 0;
  if (xInitial || yInitial) {
    const [initial, full] = xInitial ? [x, y] : [y, x];
    return full.startsWith(initial) ? INITIAL_MATCH_SCORE : 0;
  }
  const jw = jaroWinkler(x, y);
  // One letter off in a short given name ("Ramesh" vs "Rakesh") is usually a different person.
  return jw >= NAME_TOKEN_MIN ? jw : jw * 0.5;
}

/**
 * Person-name similarity that tolerates case, punctuation, initials and token order.
 * Tokens are aligned greedily by best pair score; unmatched tokens count as zero (Dice-style).
 */
export function nameSimilarity(a: string, b: string): number {
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (ta.length === 0 || tb.length === 0) return 0;
  if (ta.join("") === tb.join("")) return 1;
  if ([...ta].sort().join(" ") === [...tb].sort().join(" ")) return 1;

  const pairs: { i: number; j: number; score: number }[] = [];
  ta.forEach((x, i) =>
    tb.forEach((y, j) => {
      const score = tokenScore(x, y);
      if (score > 0) pairs.push({ i, j, score });
    }),
  );
  // Prefer higher scores, then full-token pairs over initial pairs.
  pairs.sort((p, q) => q.score - p.score);
  const usedA = new Set<number>();
  const usedB = new Set<number>();
  let total = 0;
  for (const pair of pairs) {
    if (usedA.has(pair.i) || usedB.has(pair.j)) continue;
    usedA.add(pair.i);
    usedB.add(pair.j);
    total += pair.score;
  }
  return Math.min(1, (2 * total) / (ta.length + tb.length));
}
