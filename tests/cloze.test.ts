import { deepStrictEqual, equal, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { ClozeTextError, clozeQuestion, parseCloze } from '../src/domain/cloze.ts';
import { loadLibrary, saveLibrary } from '../src/domain/library-storage.ts';
import { addCard, editCard, removeCard, removeClozeNote, removeDeck, saveClozeNote } from '../src/domain/library.ts';
import type { Library } from '../src/domain/library.ts';
import { reviewFlashcard } from '../src/domain/leitner.ts';

const deckId = 'languages';
const otherDeckId = 'history';
const initial: Library = {
  decks: [{ id: deckId, name: 'زبان‌ها' }, { id: otherDeckId, name: 'تاریخ' }],
  cards: [],
  clozeNotes: [],
};
const createdAt = Date.UTC(2026, 0, 1, 10);
const editedAt = Date.UTC(2026, 0, 2, 10);

function saveText(
  library: Library,
  text: string,
  at = createdAt,
  id = 'note',
  counterStart = 0,
) {
  let counter = counterStart;
  return saveClozeNote(library, { id, deckId, text }, at, () => `${id}-card-${++counter}`);
}

test('creates a separate immediately due card for each blank', () => {
  const library = saveText(initial, 'زبان [[فارسی]] و جهت [[راست‌به‌چپ]] است.');
  deepStrictEqual(library.clozeNotes[0].cardIds, ['note-card-1', 'note-card-2']);
  deepStrictEqual(library.cards, [
    { id: 'note-card-1', deckId, question: 'زبان […] و جهت راست‌به‌چپ است.', answer: 'فارسی', box: 1, nextReviewAt: createdAt },
    { id: 'note-card-2', deckId, question: 'زبان فارسی و جهت […] است.', answer: 'راست‌به‌چپ', box: 1, nextReviewAt: createdAt },
  ]);
});

test('accepts adjacent blanks, multiline content and trims the concealed phrase', () => {
  const parsed = parseCloze('[[ فارسی ]][[وب\nتعاملی]] در [مرورگر]');
  deepStrictEqual(parsed.answers, ['فارسی', 'وب\nتعاملی']);
  equal(clozeQuestion(parsed, 0), '[…]وب\nتعاملی در [مرورگر]');
});

test('rejects missing, empty, unmatched and nested blanks without overwriting existing cards', () => {
  const library = saveText(initial, 'زبان [[فارسی]] است.');
  for (const invalid of [' ', 'متن عادی', '[[ ]]', '[[فارسی', 'فارسی]]', '[[بیرون [[داخل]] متن]]']) {
    throws(() => saveText(library, invalid, editedAt), ClozeTextError);
  }
  equal(library.clozeNotes[0].text, 'زبان [[فارسی]] است.');
  equal(library.cards[0].id, 'note-card-1');
});

test('keeps schedule of retained gaps and adds or removes only the changed gaps', () => {
  const started = saveText(initial, 'زبان [[فارسی]]، جهت [[چپ]] و قلم [[پیش‌فرض]] است.');
  const reviewed = reviewFlashcard(started.cards[0], true, createdAt, { intervalUnit: 'day' });
  const result = saveText(
    { ...started, cards: [reviewed, ...started.cards.slice(1)] },
    'زبان اصلی [[فارسی]] و جهت [[راست]] است.',
    editedAt,
    'note',
    3,
  );
  deepStrictEqual(result.clozeNotes[0].cardIds, ['note-card-1', 'note-card-4']);
  deepStrictEqual(result.cards[0], { ...reviewed, question: 'زبان اصلی […] و جهت راست است.' });
  deepStrictEqual(result.cards[1], {
    id: 'note-card-4', deckId, question: 'زبان اصلی فارسی و جهت […] است.',
    answer: 'راست', box: 1, nextReviewAt: editedAt,
  });
});

test('keeps distinct card identities when unique phrases change order', () => {
  const started = saveText(initial, '[[اول]] و [[دوم]]');
  const reordered = saveText(started, '[[دوم]] پیش از [[اول]]', editedAt);
  deepStrictEqual(reordered.clozeNotes[0].cardIds, ['note-card-2', 'note-card-1']);
});

test('keeps identities for repeated phrases using their surrounding text', () => {
  const started = saveText(initial, 'نشانه اول [[یک]] کنار در. نشانه دوم [[یک]] کنار پنجره.');
  const reviewed = reviewFlashcard(started.cards[0], true, createdAt, { intervalUnit: 'day' });
  const inserted = saveText(
    { ...started, cards: [reviewed, started.cards[1]] },
    'نشانه سوم [[یک]] کنار میز. نشانه اول [[یک]] کنار در. نشانه دوم [[یک]] کنار پنجره.',
    editedAt,
    'note',
    2,
  );
  deepStrictEqual(inserted.clozeNotes[0].cardIds, ['note-card-3', 'note-card-1', 'note-card-2']);
  equal(inserted.cards[1].box, 2);
  equal(inserted.cards[1].nextReviewAt, reviewed.nextReviewAt);
  const removed = saveText(inserted, 'نشانه اول [[یک]] کنار در. نشانه دوم [[یک]] کنار پنجره.', editedAt);
  deepStrictEqual(removed.clozeNotes[0].cardIds, ['note-card-1', 'note-card-2']);
});

test('removes generated cards with their source or deck and leaves other cards intact', () => {
  const first = saveText(initial, 'کارت [[یک]] و [[دو]]');
  const second = saveText(first, 'کارت [[سه]]', createdAt, 'second');
  const other = addCard(second, { id: 'ordinary', deckId: otherDeckId, question: 'سؤال', answer: 'پاسخ' }, createdAt);
  throws(() => editCard(other, 'note-card-1', { question: 'سؤال دیگر', answer: 'پاسخ دیگر' }));
  throws(() => removeCard(other, 'note-card-1'));
  const removed = removeClozeNote(other, 'note');
  deepStrictEqual(removed.clozeNotes.map((note) => note.id), ['second']);
  deepStrictEqual(removed.cards.map((card) => card.id), ['second-card-1', 'ordinary']);
  const deckRemoved = removeDeck(other, deckId);
  deepStrictEqual(deckRemoved.clozeNotes, []);
  deepStrictEqual(deckRemoved.cards.map((card) => card.id), ['ordinary']);
});

test('reloads a cloze note with its card progress and accepts existing library data', () => {
  const started = saveText(initial, 'زبان [[فارسی]] و جهت [[راست]] است.');
  const library = {
    ...started,
    cards: [reviewFlashcard(started.cards[0], true, createdAt, { intervalUnit: 'day' }), started.cards[1]],
  };
  let saved: string | null = null;
  const storage = {
    getItem: () => saved,
    setItem: (_key: string, value: string) => { saved = value; },
  };
  equal(saveLibrary(library, () => storage), true);
  deepStrictEqual(loadLibrary(() => storage), { library, issue: null });
  saved = JSON.stringify({ decks: initial.decks, cards: [] });
  deepStrictEqual(loadLibrary(() => storage), { library: initial, issue: null });
});

test('recovers cards when a saved cloze source has invalid references', () => {
  const library = saveText(initial, 'عبارت [[یک]]');
  const raw = JSON.stringify({ ...library, clozeNotes: [{ ...library.clozeNotes[0], cardIds: ['missing'] }] });
  const storage = { getItem: () => raw, setItem: () => { throw new Error('Load must not rewrite storage'); } };
  deepStrictEqual(loadLibrary(() => storage), {
    library: { ...library, clozeNotes: [] },
    issue: 'invalid',
  });
});

test('keeps the surviving repeated gap when one marker is removed and nearby text changes', () => {
  const started = saveText(initial, 'الف [[یک]] کنار در. ب [[یک]] کنار پنجره.');
  const reviewed: Library = {
    ...started,
    cards: [
      { ...started.cards[0], box: 2, nextReviewAt: 1_000 },
      { ...started.cards[1], box: 4, nextReviewAt: 4_000 },
    ],
  };
  const edited = saveText(reviewed, 'الف یک کنار در. ب [[یک]] کنار حیاط.', editedAt);
  deepStrictEqual(edited.cards, [
    { ...reviewed.cards[1], question: 'الف یک کنار در. ب […] کنار حیاط.' },
  ]);
});
