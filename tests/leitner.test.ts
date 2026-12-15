import { deepStrictEqual } from 'node:assert/strict';
import { test } from 'node:test';
import { createFlashcard, reviewFlashcard } from '../src/domain/leitner.ts';
import type { LeitnerBox, ReviewSettings } from '../src/domain/types.ts';

const fields = {
  id: 'flashcard-1',
  deckId: 'deck-1',
  question: 'What is the capital of Iran?',
  answer: 'Tehran',
};
const createdAt = Date.UTC(2026, 0, 1, 10);
const reviewedAt = Date.UTC(2026, 0, 2, 15, 30);

test('a new card starts in box 1 and is immediately due', () => {
  deepStrictEqual(createFlashcard(fields, createdAt), {
    ...fields,
    box: 1,
    nextReviewAt: createdAt,
  });
});

const transitions: ReadonlyArray<{
  from: LeitnerBox;
  isCorrect: boolean;
  to: LeitnerBox;
  interval: number;
}> = [
  { from: 1, isCorrect: true, to: 2, interval: 2 },
  { from: 1, isCorrect: false, to: 1, interval: 1 },
  { from: 2, isCorrect: true, to: 3, interval: 4 },
  { from: 2, isCorrect: false, to: 1, interval: 1 },
  { from: 3, isCorrect: true, to: 4, interval: 8 },
  { from: 3, isCorrect: false, to: 1, interval: 1 },
  { from: 4, isCorrect: true, to: 5, interval: 16 },
  { from: 4, isCorrect: false, to: 1, interval: 1 },
  { from: 5, isCorrect: true, to: 5, interval: 16 },
  { from: 5, isCorrect: false, to: 1, interval: 1 },
];

const reviewModes: ReadonlyArray<{ settings: ReviewSettings; millisecondsPerUnit: number }> = [
  { settings: { intervalUnit: 'day' }, millisecondsPerUnit: 24 * 60 * 60 * 1000 },
  { settings: { intervalUnit: 'minute' }, millisecondsPerUnit: 60 * 1000 },
];

for (const { settings, millisecondsPerUnit } of reviewModes) {
  for (const { from, isCorrect, to, interval } of transitions) {
    const answer = isCorrect ? 'correct' : 'incorrect';
    test(`box ${from}, ${answer} answer: schedules box ${to} in ${interval} ${settings.intervalUnit}(s)`, () => {
      const card = Object.freeze({ ...createFlashcard(fields, createdAt), box: from });

      deepStrictEqual(reviewFlashcard(card, isCorrect, reviewedAt, settings), {
        ...fields,
        box: to,
        nextReviewAt: reviewedAt + interval * millisecondsPerUnit,
      });
    });
  }
}
