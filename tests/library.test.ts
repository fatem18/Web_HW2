import { deepStrictEqual, equal, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { addCard, addDeck, editCard, LibraryValidationError, removeCard, removeDeck, renameDeck } from '../src/domain/library.ts';
import type { Library } from '../src/domain/library.ts';
import { LIBRARY_STORAGE_KEY, loadLibrary, saveLibrary } from '../src/domain/library-storage.ts';
import { reviewFlashcard } from '../src/domain/leitner.ts';

const empty: Library = { decks: [], cards: [], clozeNotes: [] };
const createdAt = Date.UTC(2026, 0, 1, 10);
const content = { question: '  سؤال  ', answer: '  پاسخ  ' };
const deck = { id: 'deck-1', name: 'Web' };
const card = { id: 'card-1', deckId: deck.id, question: 'سؤال', answer: 'پاسخ', box: 1, nextReviewAt: createdAt } as const;

function memoryStorage(initial?: string) {
  const values = new Map<string, string>();
  if (initial !== undefined) {
    values.set(LIBRARY_STORAGE_KEY, initial);
  }
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

test('creates and renames a deck with surrounding whitespace removed', () => {
  const library = addDeck(empty, deck.id, ' Web ');
  deepStrictEqual(library.decks, [deck]);
  deepStrictEqual(renameDeck(library, deck.id, ' Web ').decks, [deck]);
  deepStrictEqual(renameDeck(library, deck.id, ' مرور وب ').decks, [{ ...deck, name: 'مرور وب' }]);
  deepStrictEqual(empty.decks, []);
});

test('rejects blank and duplicate deck names on creation and rename', () => {
  const library = addDeck(addDeck(empty, deck.id, 'Web'), 'deck-2', 'Math');
  throws(() => addDeck(library, 'deck-3', '  '), LibraryValidationError);
  throws(() => addDeck(library, 'deck-3', ' web '), LibraryValidationError);
  throws(() => renameDeck(library, deck.id, 'MATH'), LibraryValidationError);
  throws(() => renameDeck(library, deck.id, '  '), LibraryValidationError);
});

test('creates a card in box 1 and preserves review progress on edit', () => {
  const start = addDeck(empty, deck.id, deck.name);
  const added = addCard(start, { ...content, id: card.id, deckId: deck.id }, createdAt);
  deepStrictEqual(added.cards, [card]);
  const reviewed = reviewFlashcard(card, true, createdAt, { intervalUnit: 'day' });
  const edited = editCard({ ...added, cards: [reviewed] }, card.id, { question: ' سؤال دوم ', answer: ' پاسخ دوم ' });
  deepStrictEqual(edited.cards, [{ ...reviewed, question: 'سؤال دوم', answer: 'پاسخ دوم' }]);
});

test('rejects empty card fields on creation and edit, and cards with no deck', () => {
  const library = { decks: [deck], cards: [card], clozeNotes: [] };
  throws(() => addCard(library, { ...content, id: 'card-2', deckId: 'missing' }, createdAt), LibraryValidationError);
  for (const invalid of [{ ...content, question: ' ' }, { ...content, answer: ' ' }]) {
    throws(() => addCard(library, { ...invalid, id: 'card-2', deckId: deck.id }, createdAt), LibraryValidationError);
    throws(() => editCard(library, card.id, invalid), LibraryValidationError);
  }
});

test('removes just the requested card or removes a deck with its own cards', () => {
  const otherDeck = { id: 'deck-2', name: 'Math' };
  const otherCard = { ...card, id: 'card-2', deckId: otherDeck.id };
  const library = { decks: [deck, otherDeck], cards: [card, otherCard], clozeNotes: [] };
  deepStrictEqual(removeCard(library, card.id), { decks: [deck, otherDeck], cards: [otherCard], clozeNotes: [] });
  deepStrictEqual(removeDeck(library, deck.id), { decks: [otherDeck], cards: [otherCard], clozeNotes: [] });
});

test('saves and reloads a deck and its card with review progress', () => {
  const storage = memoryStorage();
  const reviewed = reviewFlashcard(card, true, createdAt, { intervalUnit: 'minute' });
  const library = { decks: [deck], cards: [reviewed], clozeNotes: [] };
  deepStrictEqual(loadLibrary(() => storage), { library: empty, issue: null });
  equal(saveLibrary(library, () => storage), true);
  deepStrictEqual(loadLibrary(() => storage), { library, issue: null });
});

test('loads invalid JSON and invalid root shapes without rewriting storage', () => {
  for (const raw of ['{broken', 'null', '{"decks":{}}']) {
    const storage = memoryStorage(raw);
    deepStrictEqual(loadLibrary(() => storage), { library: empty, issue: 'invalid' });
    equal(storage.getItem(LIBRARY_STORAGE_KEY), raw);
  }
});

test('recovers valid data and skips duplicates, invalid cards and orphan cards', () => {
  const raw = JSON.stringify({
    decks: [deck, { ...deck, id: 'duplicate-name', name: ' web ' }, { id: 'empty', name: '' }],
    cards: [card, card, { ...card, id: 'bad-box', box: 0 }, { ...card, id: 'orphan', deckId: 'missing' }],
  });
  const storage = memoryStorage(raw);
  deepStrictEqual(loadLibrary(() => storage), { library: { decks: [deck], cards: [card], clozeNotes: [] }, issue: 'invalid' });
  equal(storage.getItem(LIBRARY_STORAGE_KEY), raw);
});

test('handles a storage access or write failure', () => {
  const unavailable = () => { throw new Error('Storage disabled'); };
  deepStrictEqual(loadLibrary(unavailable), { library: empty, issue: 'unavailable' });
  const fullStorage = {
    ...memoryStorage(),
    setItem: () => { throw new Error('Quota exceeded'); },
  };
  equal(saveLibrary({ decks: [deck], cards: [card], clozeNotes: [] }, () => fullStorage), false);
  deepStrictEqual(loadLibrary(() => fullStorage), { library: empty, issue: null });
});
