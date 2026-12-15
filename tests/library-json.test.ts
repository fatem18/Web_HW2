import { deepStrictEqual, equal, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { LibraryValidationError, saveClozeNote } from '../src/domain/library.ts';
import type { Library } from '../src/domain/library.ts';
import { exportLibraryJson, parseLibraryImport, replaceLibraryData } from '../src/domain/library-json.ts';
import { loadLibrary, saveLibrary } from '../src/domain/library-storage.ts';
import { startStudy } from '../src/domain/study.ts';

const deckId = 'web';
const now = Date.UTC(2026, 0, 1, 10);
const initial: Library = {
  decks: [{ id: deckId, name: 'برنامه‌سازی وب' }],
  cards: [{ id: 'plain', deckId, question: 'Frontend library?', answer: 'React', box: 4, nextReviewAt: now }],
  clozeNotes: [],
  reviewSettings: { intervalUnit: 'minute' },
};
const withCloze = saveClozeNote(initial, { id: 'note', deckId, text: '[[React]] برای [[رابط کاربری]]' }, now, (() => {
  let index = 0;
  return () => 'cloze-' + ++index;
})());

test('exports and reimports all collections, card schedules and cloze text', () => {
  const started = startStudy(withCloze, deckId, now, 'timed');
  const raw = exportLibraryJson(started);
  const output = JSON.parse(raw);
  deepStrictEqual(Object.keys(output), ['version', 'decks', 'cards', 'clozeNotes']);
  equal(output.version, 1);
  deepStrictEqual(parseLibraryImport(raw), {
    decks: withCloze.decks, cards: withCloze.cards, clozeNotes: withCloze.clozeNotes,
  });
});

test('accepts valid older library exports and ignores embedded settings and study data', () => {
  const raw = JSON.stringify({ decks: initial.decks, cards: initial.cards, reviewSettings: null, study: {} });
  deepStrictEqual(parseLibraryImport(raw), {
    decks: initial.decks, cards: initial.cards, clozeNotes: [],
  });
});

test('rejects invalid file syntax, unsupported versions and partially invalid libraries', () => {
  const deck = initial.decks[0];
  const card = initial.cards[0];
  const invalidFiles = [
    '{broken',
    'null',
    JSON.stringify({ version: 2, decks: initial.decks, cards: initial.cards }),
    JSON.stringify({ decks: [] }),
    JSON.stringify({ decks: [deck, { ...deck, id: 'duplicate' }], cards: [] }),
    JSON.stringify({ decks: [deck], cards: [card, card] }),
    JSON.stringify({ decks: [deck], cards: [{ ...card, question: ' ' }] }),
    JSON.stringify({ decks: [deck], cards: [{ ...card, deckId: 'missing' }] }),
    JSON.stringify({ decks: [deck], cards: [{ ...card, box: 7 }] }),
    JSON.stringify({ decks: [deck], cards: [{ ...card, nextReviewAt: Number.MAX_SAFE_INTEGER }] }),
    JSON.stringify({ decks: [deck], cards: [card], clozeNotes: [{ id: 'note', deckId, text: '[[React]]', cardIds: ['missing'] }] }),
  ];
  for (const raw of invalidFiles) {
    throws(() => parseLibraryImport(raw), LibraryValidationError);
  }
});

test('replaces library data, preserves current settings and clears the unfinished session only after validation', () => {
  const started = startStudy(withCloze, deckId, now, 'timed');
  let saved: string | null = null;
  let writes = 0;
  const storage = {
    getItem: () => saved,
    setItem: (_key: string, value: string) => { saved = value; writes += 1; },
  };
  equal(saveLibrary(started, () => storage), true);
  const before = saved;
  const importJson = (raw: string) => {
    const data = parseLibraryImport(raw);
    const current = loadLibrary(() => storage).library;
    return saveLibrary(replaceLibraryData(current, data), () => storage);
  };

  throws(() => importJson(JSON.stringify({ decks: initial.decks, cards: [initial.cards[0], {}] })), LibraryValidationError);
  equal(writes, 1);
  equal(saved, before);
  deepStrictEqual(loadLibrary(() => storage).library, started);

  const incoming = {
    decks: [{ id: 'new', name: 'مجموعهٔ جایگزین' }],
    cards: [],
    clozeNotes: [],
  };
  equal(importJson(exportLibraryJson(incoming)), true);
  deepStrictEqual(loadLibrary(() => storage).library, { ...incoming, reviewSettings: initial.reviewSettings });
});
