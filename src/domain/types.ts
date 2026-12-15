export type LeitnerBox = 1 | 2 | 3 | 4 | 5;

export interface Flashcard {
  id: string;
  deckId: string;
  question: string;
  answer: string;
  box: LeitnerBox;
  /** Next review time in milliseconds since the Unix epoch. */
  nextReviewAt: number;
}

export interface ReviewSettings {
  intervalUnit: 'day' | 'minute';
}
