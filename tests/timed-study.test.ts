import { deepStrictEqual, equal, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { LibraryValidationError } from '../src/domain/library.ts';
import type { Library } from '../src/domain/library.ts';
import { loadLibrary, saveLibrary } from '../src/domain/library-storage.ts';
import {
  answerStudyCard, applyTimedAction, currentStudyCard, registerCardClock, remainingCardSeconds, startCardClock, startStudy, WARNING_SECONDS,
} from '../src/domain/study.ts';
import type { ActiveStudy } from '../src/domain/study.ts';
import type { Flashcard } from '../src/domain/types.ts';

const now = Date.UTC(2026, 0, 1, 10);
const minute = 60_000;
const day = 86_400_000;
const deckId = 'languages';
const first: Flashcard = {
  id: 'first', deckId, question: 'سؤال اول', answer: 'پاسخ اول', box: 3, nextReviewAt: now - 1_000,
};
const second: Flashcard = { ...first, id: 'second', box: 1, nextReviewAt: now };
const fixture: Library = {
  decks: [{ id: deckId, name: 'زبان‌ها' }],
  cards: [first, second],
  clozeNotes: [],
};

function active(library: Library): ActiveStudy {
  if (library.study?.status !== 'active') throw new Error('Expected an active session.');
  return library.study;
}

function clockFor(library: Library, shownAt = now) {
  const study = active(library);
  const card = currentStudyCard(library, study);
  if (!card) throw new Error('Expected a current card.');
  return startCardClock(study, card.id, shownAt, String(shownAt));
}

test('starts a full 15-second clock and reaches the warning threshold with 5 seconds left', () => {
  let started = startStudy(fixture, deckId, now, 'timed');
  const clock = clockFor(started);
  started = registerCardClock(started, clock);
  equal(clock.expiresAt, now + 15_000);
  equal(remainingCardSeconds(clock, now), 15);
  equal(remainingCardSeconds(clock, now + 9_999), WARNING_SECONDS + 1);
  equal(remainingCardSeconds(clock, now + 10_000), WARNING_SECONDS);
  equal(remainingCardSeconds(clock, now + 17_000), 0);
});

test('accepts a timely revealed answer and ignores its later timeout and repeated click', () => {
  let started = startStudy(fixture, deckId, now, 'timed');
  const clock = clockFor(started);
  started = registerCardClock(started, clock);
  equal(applyTimedAction(started, clock, 'expire', clock.expiresAt - 1), started);
  throws(() => applyTimedAction(started, clock, 'correct', now + 100), LibraryValidationError);
  const revealed = applyTimedAction(started, clock, 'reveal', now + 2_000);
  const answered = applyTimedAction(revealed, clock, 'correct', clock.expiresAt - 1);
  deepStrictEqual(active(answered).answers, [{ isCorrect: true, boxChanged: true }]);
  equal(currentStudyCard(answered, active(answered))?.id, second.id);
  equal(active(answered).answerVisible, false);
  equal(applyTimedAction(answered, clock, 'expire', clock.expiresAt), answered);
  equal(applyTimedAction(answered, clock, 'correct', clock.expiresAt), answered);
});

test('treats a manual answer at the deadline as one expired response', () => {
  let started = startStudy(fixture, deckId, now, 'timed');
  const clock = clockFor(started);
  started = registerCardClock(started, clock);
  const revealed = applyTimedAction(started, clock, 'reveal', now + 100);
  const expired = applyTimedAction(revealed, clock, 'correct', clock.expiresAt);
  deepStrictEqual(active(expired).answers, [{ isCorrect: false, boxChanged: true, timedOut: true }]);
  equal(expired.cards[0].box, 1);
  equal(expired.cards[0].nextReviewAt, clock.expiresAt + day);
  equal(expired.cards[1], second);
  equal(applyTimedAction(expired, clock, 'expire', clock.expiresAt + 200), expired);
});

test('expires an unrevealed card after a delayed callback and starts the next card at its display time', () => {
  let started = startStudy({ ...fixture, reviewSettings: { intervalUnit: 'minute' } }, deckId, now, 'timed');
  const clock = clockFor(started);
  started = registerCardClock(started, clock);
  const resumedAt = now + 30_000;
  const expired = applyTimedAction(started, clock, 'expire', resumedAt);
  equal(expired.cards[0].nextReviewAt, clock.expiresAt + minute);
  deepStrictEqual(active(expired).answers, [{ isCorrect: false, boxChanged: true, timedOut: true }]);
  equal(currentStudyCard(expired, active(expired))?.id, second.id);
  const nextClock = clockFor(expired, resumedAt);
  equal(active(expired).clock, undefined);
  equal(applyTimedAction(expired, nextClock, 'expire', nextClock.expiresAt), expired);
  equal(remainingCardSeconds(nextClock, resumedAt), 15);
});

test('reports separately timed-out cards and manually submitted incorrect answers', () => {
  let started = startStudy(fixture, deckId, now, 'timed');
  const firstClock = clockFor(started);
  started = registerCardClock(started, firstClock);
  let expired = applyTimedAction(started, firstClock, 'expire', firstClock.expiresAt);
  const secondClock = clockFor(expired, firstClock.expiresAt);
  expired = registerCardClock(expired, secondClock);
  const revealed = applyTimedAction(expired, secondClock, 'reveal', firstClock.expiresAt + 50);
  const result = applyTimedAction(revealed, secondClock, 'incorrect', firstClock.expiresAt + 100);
  deepStrictEqual(result.study, {
    status: 'complete', mode: 'timed', deckId, correct: 0, incorrect: 2,
    boxesChanged: 1, timedOut: 1, durationMs: 15_100,
  });
  equal(applyTimedAction(result, secondClock, 'expire', secondClock.expiresAt), result);
});

test('does not apply an ordinary answer or a timer from a different session to a timed card', () => {
  let started = startStudy(fixture, deckId, now, 'timed');
  const clock = clockFor(started);
  started = registerCardClock(started, clock);
  const revealed = applyTimedAction(started, clock, 'reveal', now + 100);
  throws(() => answerStudyCard(revealed, first.id, true, now + 100), LibraryValidationError);
  const newer = startStudy(fixture, deckId, now + 500, 'timed');
  equal(applyTimedAction(newer, clock, 'expire', clock.expiresAt), newer);
});

test('reloads a timed session with saved progress but starts a fresh clock for the same card', () => {
  let started = startStudy(fixture, deckId, now, 'timed');
  const firstClock = clockFor(started);
  started = registerCardClock(started, firstClock);
  let expired = applyTimedAction(started, firstClock, 'expire', firstClock.expiresAt);
  const secondClock = clockFor(expired, firstClock.expiresAt);
  expired = registerCardClock(expired, secondClock);
  const revealed = applyTimedAction(expired, secondClock, 'reveal', firstClock.expiresAt + 100);
  let serialized: string | null = null;
  const storage = {
    getItem: () => serialized,
    setItem: (_key: string, value: string) => { serialized = value; },
  };
  equal(saveLibrary(revealed, () => storage), true);
  const loaded = loadLibrary(() => storage);
  deepStrictEqual(loaded, { library: revealed, issue: null });
  equal(currentStudyCard(loaded.library, active(loaded.library))?.id, second.id);
  equal(active(loaded.library).answerVisible, true);
  const reloadedAt = secondClock.expiresAt - 400;
  const reloadedClock = clockFor(loaded.library, reloadedAt);
  equal(remainingCardSeconds(reloadedClock, reloadedAt), 15);
  equal(reloadedClock.expiresAt, reloadedAt + 15_000);
  const resumed = registerCardClock(loaded.library, reloadedClock);
  equal(applyTimedAction(resumed, secondClock, 'expire', secondClock.expiresAt), resumed);
  equal(applyTimedAction(resumed, reloadedClock, 'expire', secondClock.expiresAt), resumed);
  deepStrictEqual(active(loaded.library).answers, [{ isCorrect: false, boxChanged: true, timedOut: true }]);
});

test('loads sessions saved before timed mode as ordinary sessions', () => {
  const previous = active(startStudy(fixture, deckId, now));
  const raw = JSON.stringify({ ...fixture, study: { ...previous, mode: undefined } });
  const result = loadLibrary(() => ({ getItem: () => raw, setItem: () => undefined }));
  equal(result.issue, null);
  deepStrictEqual(result.library.study, previous);
});

test('ending a timed session before expiration leaves the unanswered card unchanged', () => {
  let started = startStudy(fixture, deckId, now, 'timed');
  const clock = clockFor(started);
  started = registerCardClock(started, clock);
  const result = applyTimedAction(started, clock, 'finish', now + 400);
  deepStrictEqual(result.cards, fixture.cards);
  deepStrictEqual(result.study, {
    status: 'complete', mode: 'timed', deckId, correct: 0, incorrect: 0,
    boxesChanged: 0, timedOut: 0, durationMs: 400,
  });
});
