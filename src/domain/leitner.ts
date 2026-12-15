import type { Flashcard, LeitnerBox, ReviewSettings } from './types';

const BOX_RULES: Record<LeitnerBox, { nextBox: LeitnerBox; interval: number }> = {
  1: { nextBox: 2, interval: 1 },
  2: { nextBox: 3, interval: 2 },
  3: { nextBox: 4, interval: 4 },
  4: { nextBox: 5, interval: 8 },
  5: { nextBox: 5, interval: 16 },
};

const MILLISECONDS_PER_UNIT = {
  minute: 60_000,
  day: 86_400_000,
} satisfies Record<ReviewSettings['intervalUnit'], number>;

export function createFlashcard(
  fields: Omit<Flashcard, 'box' | 'nextReviewAt'>,
  createdAt: number,
): Flashcard {
  return { ...fields, box: 1, nextReviewAt: createdAt };
}

export function reviewFlashcard(
  card: Flashcard,
  isCorrect: boolean,
  reviewedAt: number,
  settings: ReviewSettings,
): Flashcard {
  const box = isCorrect ? BOX_RULES[card.box].nextBox : 1;
  const interval = BOX_RULES[box].interval * MILLISECONDS_PER_UNIT[settings.intervalUnit];

  return { ...card, box, nextReviewAt: reviewedAt + interval };
}
