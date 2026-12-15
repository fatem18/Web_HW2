import { deepStrictEqual } from 'node:assert/strict';
import { test } from 'node:test';
import { searchCards } from '../src/domain/card-search.ts';
import type { Flashcard } from '../src/domain/types.ts';

const now = Date.UTC(2026, 0, 1, 10);
const deckId = 'web';
const cards: readonly Flashcard[] = Object.freeze([
  { id: 'question', deckId, question: 'What is REACT?', answer: 'A UI library', box: 1, nextReviewAt: now },
  { id: 'answer', deckId, question: 'Name a library', answer: 'React', box: 2, nextReviewAt: now + 60_000 },
  { id: 'other', deckId, question: 'معنی سررسید چیست؟', answer: 'زمان مرور رسیده است.', box: 1, nextReviewAt: now - 1 },
]);

test('searches both question and answer without case sensitivity and combines the due status', () => {
  deepStrictEqual(searchCards(cards, '  rEaCt  ', 'all', now).map((card) => card.id), ['question', 'answer']);
  deepStrictEqual(searchCards(cards, 'REACT', 'due', now).map((card) => card.id), ['question']);
  deepStrictEqual(searchCards(cards, 'react', 'upcoming', now).map((card) => card.id), ['answer']);
  deepStrictEqual(searchCards(cards, 'زمان مرور', 'upcoming', now), []);
  deepStrictEqual(searchCards(cards, 'زمان مرور', 'due', now).map((card) => card.id), ['other']);
});

test('filter changes and empty search queries never remove cards from the source list', () => {
  searchCards(cards, 'other text', 'upcoming', now);
  deepStrictEqual(searchCards(cards, ' ', 'all', now), cards);
  deepStrictEqual(searchCards(cards, '', 'due', now + 60_000), cards);
});
