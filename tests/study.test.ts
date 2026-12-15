import { deepStrictEqual, equal, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { LibraryValidationError, removeDeck } from '../src/domain/library.ts';
import type { Library } from '../src/domain/library.ts';
import { loadLibrary, saveLibrary } from '../src/domain/library-storage.ts';
import { answerStudyCard, currentStudyCard, finishStudy, reconcileStudyCards, showStudyAnswer, startStudy, studySchedule } from '../src/domain/study.ts';
import type { ActiveStudy } from '../src/domain/study.ts';
import type { Flashcard } from '../src/domain/types.ts';

const now = Date.UTC(2026, 0, 1, 10);
const minute = 60_000;
const day = 86_400_000;
const deckId = 'languages';
const otherDeckId = 'history';

function flashcard(id: string, nextReviewAt: number, box: Flashcard['box'] = 1, deck = deckId): Flashcard {
  return { id, deckId: deck, question: id, answer: 'پاسخ', box, nextReviewAt };
}

const oldest = flashcard('oldest', now - 60, 2);
const dueNow = flashcard('due-now', now, 5);
const future = flashcard('future', now + minute);
const otherDeckCard = flashcard('other-deck', now - 100, 1, otherDeckId);
const initial: Library = {
  decks: [{ id: deckId, name: 'زبان‌ها' }, { id: otherDeckId, name: 'تاریخ' }],
  cards: [future, dueNow, otherDeckCard, oldest],
  clozeNotes: [],
};

function active(library: Library): ActiveStudy {
  if (library.study?.status !== 'active') throw new Error('Expected an unfinished study session.');
  return library.study;
}

function record(library: Library, id: string, isCorrect: boolean, at: number) {
  return answerStudyCard(showStudyAnswer(library, id), id, isCorrect, at);
}

test('queues only the selected deck’s due cards, oldest first, including cards due now', () => {
  const started = startStudy(initial, deckId, now);
  deepStrictEqual(active(started).cardIds, [oldest.id, dueNow.id]);
  equal(currentStudyCard(started, active(started))?.id, oldest.id);
  equal(active(started).answerVisible, false);
  equal(studySchedule(initial.cards, deckId, now).nextReviewAt, future.nextReviewAt);
});

test('rejects a second unfinished session and a session without due cards', () => {
  const started = startStudy(initial, deckId, now);
  throws(() => startStudy(started, otherDeckId, now), LibraryValidationError);
  const library = { ...initial, cards: [future, otherDeckCard] };
  deepStrictEqual(studySchedule(library.cards, deckId, now), { dueCards: [], nextReviewAt: future.nextReviewAt });
  throws(() => startStudy(library, deckId, now), LibraryValidationError);
});

test('requires a revealed answer and rejects a repeated or stale response', () => {
  const started = startStudy(initial, deckId, now);
  throws(() => answerStudyCard(started, oldest.id, true, now), LibraryValidationError);
  throws(() => showStudyAnswer(started, dueNow.id), LibraryValidationError);
  const answered = record(started, oldest.id, true, now + 5);
  equal(currentStudyCard(answered, active(answered))?.id, dueNow.id);
  equal(active(answered).answerVisible, false);
  throws(() => answerStudyCard(showStudyAnswer(answered, dueNow.id), oldest.id, true, now + 10), LibraryValidationError);
  equal(active(answered).answers.length, 1);
});

test('updates the reviewed card and completes the session with correct summary and elapsed time', () => {
  const started = startStudy(initial, deckId, now);
  const answered = record(started, oldest.id, true, now + 1_000);
  deepStrictEqual(answered.cards.find((card) => card.id === oldest.id), {
    ...oldest, box: 3, nextReviewAt: now + 1_000 + 4 * day,
  });
  const result = record(answered, dueNow.id, false, now + 3_000);
  deepStrictEqual(result.study, {
    status: 'complete', mode: 'normal', timedOut: 0, deckId, correct: 1, incorrect: 1, boxesChanged: 2, durationMs: 3_000,
  });
  equal(result.cards.find((card) => card.id === dueNow.id)?.nextReviewAt, now + 3_000 + day);
  equal(result.cards.find((card) => card.id === future.id), future);
  equal(result.cards.find((card) => card.id === otherDeckCard.id), otherDeckCard);
});

test('does not count a correct answer in box 5 as a box change', () => {
  const started = startStudy({ ...initial, cards: [dueNow] }, deckId, now);
  const result = record(started, dueNow.id, true, now + 100);
  deepStrictEqual(result.study, {
    status: 'complete', mode: 'normal', timedOut: 0, deckId, correct: 1, incorrect: 0, boxesChanged: 0, durationMs: 100,
  });
  equal(result.cards[0].nextReviewAt, now + 100 + 16 * day);
});

test('ending early leaves revealed but unanswered cards unchanged', () => {
  const answered = record(startStudy(initial, deckId, now), oldest.id, false, now + 100);
  const revealed = showStudyAnswer(answered, dueNow.id);
  const result = finishStudy(revealed, now + 300);
  deepStrictEqual(result.study, {
    status: 'complete', mode: 'normal', timedOut: 0, deckId, correct: 0, incorrect: 1, boxesChanged: 1, durationMs: 300,
  });
  equal(result.cards.find((card) => card.id === dueNow.id), dueNow);
});

test('reloads a session with submitted answers and restores the reveal state and interval', () => {
  const configured: Library = { ...initial, reviewSettings: { intervalUnit: 'minute' } };
  const answered = record(startStudy(configured, deckId, now), oldest.id, true, now + 1_000);
  const pending = showStudyAnswer(answered, dueNow.id);
  let serialized: string | null = null;
  const storage = {
    getItem: () => serialized,
    setItem: (_key: string, value: string) => { serialized = value; },
  };
  equal(saveLibrary(pending, () => storage), true);
  const reloaded = loadLibrary(() => storage);
  equal(reloaded.issue, null);
  deepStrictEqual(reloaded.library, pending);
  equal(active(reloaded.library).answerVisible, true);
  equal(currentStudyCard(reloaded.library, active(reloaded.library))?.id, dueNow.id);
  equal(reloaded.library.cards.find((card) => card.id === oldest.id)?.nextReviewAt, now + 1_000 + 4 * minute);
  const completed = answerStudyCard(reloaded.library, dueNow.id, false, now + 2_000);
  equal(saveLibrary(completed, () => storage), true);
  deepStrictEqual(loadLibrary(() => storage), { library: completed, issue: null });
});

test('discards an invalid saved session and deletes an active session with its deck', () => {
  const started = startStudy(initial, deckId, now);
  const raw = JSON.stringify({ ...started, study: { ...active(started), cardIds: [oldest.id, 'missing-card'] } });
  const storage = { getItem: () => raw, setItem: () => { throw new Error('Load must not rewrite storage'); } };
  deepStrictEqual(loadLibrary(() => storage), { library: initial, issue: 'invalid' });
  equal(removeDeck(started, otherDeckId).study, started.study);
  equal(removeDeck(started, deckId).study, undefined);
});

test('keeps answered progress when library edits remove cards from a pending session', () => {
  const answered = record(startStudy(initial, deckId, now), oldest.id, true, now + 100);
  const withoutAnsweredCard = { ...answered, cards: answered.cards.filter((card) => card.id !== oldest.id) };
  const raw = JSON.stringify(withoutAnsweredCard);
  const storage = { getItem: () => raw, setItem: () => undefined };
  deepStrictEqual(loadLibrary(() => storage), { library: withoutAnsweredCard, issue: null });
  const result = reconcileStudyCards({
    ...withoutAnsweredCard,
    cards: withoutAnsweredCard.cards.filter((card) => card.id !== dueNow.id),
  }, now + 500);
  deepStrictEqual(result.study, {
    status: 'complete', mode: 'normal', deckId, correct: 1, incorrect: 0,
    boxesChanged: 1, timedOut: 0, durationMs: 500,
  });
});
