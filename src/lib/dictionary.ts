export interface Dictionary {
  /** Words in descending frequency order. */
  readonly words: readonly string[];
  /** lowercase word -> zero based frequency rank */
  readonly rank: Map<string, number>;
  /** length -> words of that length, used to prune candidate search */
  readonly byLength: readonly (readonly string[])[];
  readonly size: number;
}

/**
 * Parses the bundled dictionary file. Each non-empty line is `word<tab>count`;
 * line order is the frequency order, so the index doubles as the rank.
 */
export function parseDictionary(source: string): Dictionary {
  const words: string[] = [];
  const rank = new Map<string, number>();
  let maxLength = 1;

  for (const line of source.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const word = trimmed.split(/\s+/)[0].toLowerCase();
    if (!word || rank.has(word)) continue;
    rank.set(word, words.length);
    words.push(word);
    if (word.length > maxLength) maxLength = word.length;
  }

  const byLength: string[][] = Array.from({ length: maxLength + 1 }, () => []);
  for (const word of words) byLength[word.length].push(word);

  return { words, rank, byLength, size: words.length };
}

let pending: Promise<Dictionary> | null = null;

export function loadDictionary(): Promise<Dictionary> {
  if (!pending) {
    const url = `${import.meta.env.BASE_URL}dictionary.txt`;
    pending = fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`Dictionary request failed: ${response.status}`);
        return response.text();
      })
      .then(parseDictionary);
  }
  return pending;
}
