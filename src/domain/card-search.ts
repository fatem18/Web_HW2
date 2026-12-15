import type { Flashcard } from './types';

export type DueFilter = 'all' | 'due' | 'upcoming';

export function searchCards(
  cards: readonly Flashcard[],
  search: string,
  filter: DueFilter,
  now: number,
): Flashcard[] {
  const query = search.trim().toLowerCase();
  return cards.filter((card) => {
    const due = card.nextReviewAt <= now;
    if (filter === 'due' && !due || filter === 'upcoming' && due) {
      return false;
    }
    return card.question.toLowerCase().includes(query) || card.answer.toLowerCase().includes(query);
  });
}
