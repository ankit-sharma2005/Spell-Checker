# Scribe — real-time spell checker

Scribe checks a passage of text as you type, underlines every word it doesn't
recognise, and ranks replacement candidates by *why* they're plausible rather
than by raw distance alone.

Paste or type into the editor and mistakes are highlighted live. Click any
underlined word — or any word in the sidebar — to see its ranked candidates
with the metric that produced them:

| Word | Candidates | d | similarity | frequency rank |
|------|-----------|---|------------|----------------|
| teh  | the, tech, ten, … | 1 | 67% | #1 |

Each suggestion is scored from three signals:

- **Closeness (70%)** — Damerau–Levenshtein (optimal string alignment) distance,
  so a single transposition costs the same as a single edit.
- **Dictionary frequency (20%)** — how common the candidate is in English, taken
  from its rank in the bundled word list.
- **Shared prefix (10%)** — a small tie-breaker that favours words that start the
  way you started typing.

Candidates are pruned by a length window around the misspelling before scoring,
so lookups stay instant on a 49,426-word dictionary and the whole thing runs in
the browser with no network calls, no API keys and no accounts.

## Features

- Live highlighting while typing, with the native caret and selection preserved
- Per-word ranked suggestions plus edit distance, similarity and frequency rank
- One-click replace with automatic case matching (start of sentence, ALL CAPS)
- "Replace all N" to fix a repeated typo across the whole passage
- Add words to a personal dictionary (persisted in `localStorage`), removable again
- Reading stats: word count, unique words, misspellings, accuracy
- Recognition of regular inflections (plurals, `-es`/`-ies`, possessives) to avoid
  false positives on words missing from the corpus

## Getting started

```bash
bun install
bun run dev      # http://127.0.0.1:5173
bun run build    # typecheck + production build