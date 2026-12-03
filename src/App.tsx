import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { loadDictionary, type Dictionary } from "./lib/dictionary";
import {
  WEIGHT_CLOSENESS,
  WEIGHT_FREQUENCY,
  WEIGHT_PREFIX,
  isMisspelled,
  matchCase,
  suggestFor,
  tokenize,
  type Token,
} from "./lib/spellcheck";

const STORAGE_KEY = "scribe:custom-words";

export const SAMPLE_TEXT = `There are alot of smal mistakes that slip into a first draft, and even
experienced writters miss them. A good checker should not only flag teh obvious
typos but also sugest ranked replacements, so each problem can be fixed with a
single click. Seperate panels for the passage and for the similarity matrics keep
the writing flow intact while the highlights update in real time as you type.

When a word is genuinely unfamilliar — a name, a product, a peice of jargon — you
can add it to your own dictionary and it stops being flagged. Everything here runs
locally in the browser: no passage you type is ever sent anywhere.`;

interface Analysis {
  wordCount: number;
  uniqueCount: number;
  mistakes: Token[];
  unique: { word: string; raw: string; count: number; first: Token }[];
}

function analyze(text: string, dictionary: Dictionary | null, custom: Set<string>): Analysis {
  const tokens = tokenize(text);
  const words = new Set<string>();
  for (const token of tokens) words.add(token.normalized);

  if (!dictionary) {
    return { wordCount: tokens.length, uniqueCount: words.size, mistakes: [], unique: [] };
  }

  const mistakes = tokens.filter((token) => isMisspelled(token, dictionary, custom));
  const grouped = new Map<string, { word: string; raw: string; count: number; first: Token }>();

  for (const token of mistakes) {
    const entry = grouped.get(token.normalized);
    if (entry) entry.count += 1;
    else
      grouped.set(token.normalized, {
        word: token.normalized,
        raw: token.raw,
        count: 1,
        first: token,
      });
  }

  const unique = [...grouped.values()].sort(
    (a, b) => b.count - a.count || a.word.localeCompare(b.word),
  );

  return { wordCount: tokens.length, uniqueCount: words.size, mistakes, unique };
}

function readCustomWords(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is string => typeof entry === "string");
  } catch {
    return [];
  }
}

export default function App() {
  const [dictionary, setDictionary] = useState<Dictionary | null>(null);
  const [text, setText] = useState(SAMPLE_TEXT);
  const [customWords, setCustomWords] = useState<string[]>(readCustomWords);
  const [active, setActive] = useState<Token | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    loadDictionary()
      .then((loaded) => {
        if (alive) setDictionary(loaded);
      })
      .catch(() => {
        if (alive) setDictionary(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(customWords));
    } catch {
      /* storage may be unavailable; the session still works */
    }
  }, [customWords]);

  const customSet = useMemo(() => new Set(customWords), [customWords]);
  const analysis = useMemo(() => analyze(text, dictionary, customSet), [text, dictionary, customSet]);

  const syncOverlay = useCallback(() => {
    const area = textareaRef.current;
    const overlay = overlayRef.current;
    if (!area || !overlay) return;
    overlay.scrollTop = area.scrollTop;
    overlay.scrollLeft = area.scrollLeft;
  }, []);

  useEffect(() => {
    syncOverlay();
  }, [text, syncOverlay]);

  // A new keystroke invalidates the currently inspected word.
  useEffect(() => {
    setActive(null);
  }, [text]);

  const activeIsCurrent = active !== null && text.slice(active.start, active.end) === active.raw;
  const activeWord = activeIsCurrent ? active.normalized : null;
  const activeRaw = activeIsCurrent ? active.raw : "";
  const activeCount = activeWord
    ? (analysis.unique.find((entry) => entry.word === activeWord)?.count ?? 0)
    : 0;

  const suggestions = useMemo(
    () => (activeWord && dictionary ? suggestFor(activeWord, dictionary, 8) : []),
    [activeWord, dictionary],
  );

  const highlight = useMemo(() => {
    const nodes: ReactNode[] = [];
    let cursor = 0;
    for (const mistake of analysis.mistakes) {
      if (mistake.start > cursor) nodes.push(text.slice(cursor, mistake.start));
      const isActive = activeIsCurrent && active?.start === mistake.start;
      nodes.push(
        <mark key={mistake.start} className={isActive ? "hit is-active" : "hit"}>
          {mistake.raw}
        </mark>,
      );
      cursor = mistake.end;
    }
    if (cursor < text.length) nodes.push(text.slice(cursor));
    return nodes;
  }, [analysis.mistakes, text, activeIsCurrent, active]);

  const selectMistake = useCallback((token: Token) => {
    setActive(token);
    const area = textareaRef.current;
    if (!area) return;
    area.focus();
    area.setSelectionRange(token.end, token.end);
    const lineHeight = 31;
    const line = Math.floor(token.start / 80);
    area.scrollTop = Math.max(0, line * lineHeight - area.clientHeight / 3);
    syncOverlay();
  }, [syncOverlay]);

  const handleCaret = useCallback(() => {
    const area = textareaRef.current;
    if (!area) return;
    const caret = area.selectionStart;
    const hit = analysis.mistakes.find((token) => caret >= token.start && caret <= token.end);
    if (hit) setActive(hit);
  }, [analysis.mistakes]);

  const applyCandidate = useCallback(
    (replacement: string) => {
      if (!active || !activeIsCurrent) return;
      const value = matchCase(active.raw, replacement);
      setText(text.slice(0, active.start) + value + text.slice(active.end));
      const caret = active.start + value.length;
      requestAnimationFrame(() => {
        const area = textareaRef.current;
        if (!area) return;
        area.focus();
        area.setSelectionRange(caret, caret);
      });
    },
    [active, activeIsCurrent, text],
  );

  const applyAll = useCallback(
    (replacement: string) => {
      if (!active || !activeIsCurrent) return;
      const targets = analysis.mistakes.filter((token) => token.normalized === active.normalized);
      let next = text;
      for (let i = targets.length - 1; i >= 0; i -= 1) {
        const token = targets[i];
        next = next.slice(0, token.start) + matchCase(token.raw, replacement) + next.slice(token.end);
      }
      setText(next);
    },
    [active, activeIsCurrent, analysis.mistakes, text],
  );

  const addToDictionary = useCallback((word: string) => {
    setCustomWords((previous) =>
      previous.includes(word) ? previous : [...previous, word].sort((a, b) => a.localeCompare(b)),
    );
    setActive(null);
  }, []);

  const removeCustomWord = useCallback((word: string) => {
    setCustomWords((previous) => previous.filter((entry) => entry !== word));
  }, []);

  const accuracy =
    analysis.wordCount === 0
      ? 100
      : ((analysis.wordCount - analysis.mistakes.length) / analysis.wordCount) * 100;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="mark" aria-hidden="true">
            S
          </div>
          <div>
            <h1>Scribe</h1>
            <p>Real-time spelling, edit distance and ranked fixes</p>
          </div>
        </div>
        <div className="actions">
          <button className="ghost" type="button" onClick={() => setText(SAMPLE_TEXT)}>
            Load sample
          </button>
          <button className="ghost" type="button" onClick={() => setText("")}>
            Clear
          </button>
        </div>
      </header>

      <main className="layout">
        <section className="editor-card">
          <div className="stats">
            <div className="stat">
              <span>Words</span>
              <strong>{analysis.wordCount}</strong>
            </div>
            <div className="stat">
              <span>Unique</span>
              <strong>{analysis.uniqueCount}</strong>
            </div>
            <div className="stat">
              <span>Misspellings</span>
              <strong className={analysis.mistakes.length > 0 ? "bad" : "good"}>
                {analysis.mistakes.length}
              </strong>
            </div>
            <div className="stat">
              <span>Accuracy</span>
              <strong>{accuracy.toFixed(1)}%</strong>
            </div>
          </div>

          <div className="editor">
            <div className="overlay" ref={overlayRef} aria-hidden="true">
              {highlight}
            </div>
            <textarea
              ref={textareaRef}
              value={text}
              spellCheck={false}
              placeholder="Paste or type a passage — misspellings appear underlined as you write."
              onChange={(event) => setText(event.target.value)}
              onScroll={syncOverlay}
              onSelect={handleCaret}
              onClick={handleCaret}
              aria-label="Passage to check"
            />
          </div>

          <footer className="editor-foot">
            <span>
              {dictionary
                ? `${dictionary.size.toLocaleString()} words in dictionary · checked on your device`
                : "Loading dictionary…"}
            </span>
            {customWords.length > 0 && (
              <div className="chips">
                {customWords.map((word) => (
                  <span className="chip" key={word}>
                    {word}
                    <button
                      type="button"
                      onClick={() => removeCustomWord(word)}
                      aria-label={`Remove ${word} from your dictionary`}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </footer>
        </section>

        <aside className="panel">
          {activeWord ? (
            <div className="detail">
              <p className="eyebrow">Misspelled word</p>
              <h2 className="word">{activeRaw}</h2>
              <p className="meta">
                {activeCount} occurrence{activeCount === 1 ? "" : "s"} · not in dictionary
              </p>

              <div className="section-head">
                <span>Ranked candidates</span>
                <span className="hint">click to replace</span>
              </div>

              {suggestions.length > 0 ? (
                <ul className="suggestions">
                  {suggestions.map((suggestion) => (
                    <li key={suggestion.word}>
                      <button
                        type="button"
                        className="suggestion"
                        onClick={() => applyCandidate(suggestion.word)}
                        title={`${suggestion.word}: edit distance ${suggestion.distance}, similarity ${Math.round(
                          suggestion.similarity * 100,
                        )}%, frequency rank ${suggestion.rank}, score ${(suggestion.score * 100).toFixed(1)}`}
                      >
                        <span className="cand">{suggestion.word}</span>
                        <span className="metrics">
                          <span>d {suggestion.distance}</span>
                          <span>{Math.round(suggestion.similarity * 100)}%</span>
                          <span>#{suggestion.rank.toLocaleString()}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty">
                  {dictionary ? "No close candidates in the dictionary." : "Loading dictionary…"}
                </p>
              )}

              <div className="row">
                {activeCount > 1 && (
                  <button
                    type="button"
                    className="primary"
                    disabled={suggestions.length === 0}
                    onClick={() => applyAll(suggestions[0].word)}
                  >
                    Replace all {activeCount}
                  </button>
                )}
                <button type="button" className="ghost" onClick={() => addToDictionary(activeWord)}>
                  Add to dictionary
                </button>
              </div>

              <p className="note">
                Candidates are ranked by Damerau–Levenshtein closeness ({WEIGHT_CLOSENESS * 100}
                %), dictionary frequency ({WEIGHT_FREQUENCY * 100}%) and shared prefix (
                {WEIGHT_PREFIX * 100}%). <strong>d</strong> is edit distance, % is similarity and{" "}
                <strong>#</strong> is frequency rank.
              </p>
            </div>
          ) : (
            <div className="overview">
              <p className="eyebrow">Flagged words</p>
              <h2 className="word">
                {analysis.unique.length === 0
                  ? "Clean draft"
                  : `${analysis.unique.length} word${analysis.unique.length === 1 ? "" : "s"} to review`}
              </h2>
              <p className="meta">
                {analysis.unique.length === 0
                  ? "Every word is in the dictionary."
                  : "Select a word to see its similarity metrics and ranked replacements."}
              </p>

              <div className="section-head">
                <span>Word</span>
                <span className="hint">occurrences</span>
              </div>

              <div className="list">
                {analysis.unique.map((entry) => (
                  <button
                    type="button"
                    key={entry.word}
                    className="word-row"
                    onClick={() => selectMistake(entry.first)}
                  >
                    <span className="w">{entry.raw}</span>
                    <span className="count">{entry.count}×</span>
                  </button>
                ))}
                {analysis.unique.length === 0 && text.trim().length === 0 && (
                  <p className="empty">The passage is empty — start typing above.</p>
                )}
              </div>
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}
