import type { Dictionary } from "./dictionary";

export interface Token {
  /** The text exactly as typed. */
  raw: string;
  start: number;
  end: number;
  /** Lowercase, straight apostrophes. */
  normalized: string;
}

const WORD_PATTERN = /[A-Za-z]+(?:['\u2019][A-Za-z]+)*/g;

export function normalize(word: string): string {
  return word.replace(/\u2019/g, "'").toLowerCase();
}

export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  WORD_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = WORD_PATTERN.exec(text)) !== null) {
    const raw = match[0];
    tokens.push({
      raw,
      start: match.index,
      end: match.index + raw.length,
      normalized: normalize(raw),
    });
  }
  return tokens;
}

/**
 * Damerau-Levenshtein distance (optimal string alignment): insertions,
 * deletions, substitutions and adjacent transpositions each cost 1.
 */
export function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let twoBack = new Int32Array(n + 1);
  let previous = new Int32Array(n + 1);
  let current = new Int32Array(n + 1);

  for (let j = 0; j <= n; j += 1) previous[j] = j;

  for (let i = 1; i <= m; i += 1) {
    current[0] = i;
    const aChar = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j += 1) {
      const substitution = aChar === b.charCodeAt(j - 1) ? 0 : 1;
      let best = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + substitution);
      if (
        i > 1 &&
        j > 1 &&
        aChar === b.charCodeAt(j - 2) &&
        a.charCodeAt(i - 2) === b.charCodeAt(j - 1)
      ) {
        const transposition = twoBack[j - 2] + 1;
        if (transposition < best) best = transposition;
      }
      current[j] = best;
    }
    const recycled = twoBack;
    twoBack = previous;
    previous = current;
    current = recycled;
  }

  return previous[n];
}

export interface Suggestion {
  word: string;
  /** Damerau-Levenshtein distance from the typed word. */
  distance: number;
  /** 1 - distance / max(len) in the range 0..1 */
  similarity: number;
  /** Frequency weight in the range 0..1 (common words score higher). */
  frequency: number;
  /** 1-based position in the frequency-ordered dictionary. */
  rank: number;
  /** Combined ranking score in the range 0..1. */
  score: number;
}

/** Closeness (1 / (1 + distance)) leads the ranking so a nearer word always wins. */
export const WEIGHT_CLOSENESS = 0.7;
export const WEIGHT_FREQUENCY = 0.2;
export const WEIGHT_PREFIX = 0.1;

const suggestionCache = new Map<string, Suggestion[]>();

function commonPrefixLength(a: string, b: string): number {
  const limit = Math.min(a.length, b.length);
  let i = 0;
  while (i < limit && a.charCodeAt(i) === b.charCodeAt(i)) i += 1;
  return i;
}

export function suggestFor(word: string, dictionary: Dictionary, limit = 8): Suggestion[] {
  const query = normalize(word);
  if (query.length === 0) return [];

  const cacheKey = `${limit}:${query}`;
  const cached = suggestionCache.get(cacheKey);
  if (cached) return cached;

  const length = query.length;
  const maxDistance = length <= 3 ? 1 : length <= 6 ? 2 : 3;
  const minLength = Math.max(1, length - maxDistance);
  const maxLength = Math.min(dictionary.byLength.length - 1, length + maxDistance);
  const logTotal = Math.log10(dictionary.size + 1);

  const results: Suggestion[] = [];
  for (let len = minLength; len <= maxLength; len += 1) {
    const bucket = dictionary.byLength[len];
    for (let k = 0; k < bucket.length; k += 1) {
      const candidate = bucket[k];
      const distance = editDistance(query, candidate);
      if (distance > maxDistance) continue;

      const span = Math.max(length, candidate.length);
      const rank = dictionary.rank.get(candidate) ?? 0;
      const similarity = 1 - distance / span;
      const frequency = 1 - Math.log10(rank + 1) / logTotal;
      const prefix = commonPrefixLength(query, candidate) / span;

      const closeness = 1 / (1 + distance);

      results.push({
        word: candidate,
        distance,
        similarity,
        frequency,
        rank: rank + 1,
        score: WEIGHT_CLOSENESS * closeness + WEIGHT_FREQUENCY * frequency + WEIGHT_PREFIX * prefix,
      });
    }
  }

  results.sort((a, b) => b.score - a.score || a.rank - b.rank);
  const top = results.slice(0, limit);

  if (suggestionCache.size > 500) suggestionCache.clear();
  suggestionCache.set(cacheKey, top);
  return top;
}

function isKnown(word: string, dictionary: Dictionary, custom: Set<string>): boolean {
  return custom.has(word) || dictionary.rank.has(word);
}

function isKnownStem(stem: string, dictionary: Dictionary, custom: Set<string>): boolean {
  return stem.length > 1 && isKnown(stem, dictionary, custom);
}

/**
 * A token is valid when it, or a simple inflection of a dictionary word, is
 * known. Frequency corpora list headwords unevenly — "typo" appears but "typos"
 * does not — so plurals and third person verbs are resolved against their stem.
 */
export function isMisspelled(token: Token, dictionary: Dictionary, custom: Set<string>): boolean {
  const word = token.normalized;
  if (isKnown(word, dictionary, custom)) return false;

  if (word.endsWith("'s") && isKnownStem(word.slice(0, -2), dictionary, custom)) return false;

  if (word.endsWith("s") && !word.endsWith("ss")) {
    if (isKnownStem(word.slice(0, -1), dictionary, custom)) return false;
    if (word.endsWith("ies") && isKnownStem(word.slice(0, -3) + "y", dictionary, custom)) {
      return false;
    }
    if (word.endsWith("es")) {
      const withoutEs = word.slice(0, -2);
      if (isKnownStem(withoutEs, dictionary, custom)) return false;
      if (isKnownStem(withoutEs + "e", dictionary, custom)) return false;
    }
  }

  return true;
}

/** Carries the capitalization of the typed word onto the replacement. */
export function matchCase(original: string, replacement: string): string {
  if (replacement.length === 0) return replacement;
  if (original.length > 1 && original === original.toUpperCase()) return replacement.toUpperCase();
  const first = original[0];
  if (first && first === first.toUpperCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}
