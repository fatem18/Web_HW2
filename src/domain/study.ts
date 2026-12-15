import type { Library } from './library.ts';
import { LibraryValidationError } from './library.ts';
import { reviewFlashcard } from './leitner.ts';
import type { Flashcard, ReviewSettings } from './types';

export type StudyMode = 'normal' | 'timed';

interface StudyAnswer {
  isCorrect: boolean;
  boxChanged: boolean;
  timedOut?: true;
}

export interface ActiveStudy {
  status: 'active';
  mode: StudyMode;
  deckId: string;
  startedAt: number;
  settings: ReviewSettings;
  cardIds: readonly string[];
  answers: readonly StudyAnswer[];
  answerVisible: boolean;
  clock?: TimedCardClock;
}

export interface StudyResult {
  status: 'complete';
  mode: StudyMode;
  deckId: string;
  correct: number;
  incorrect: number;
  boxesChanged: number;
  timedOut: number;
  durationMs: number;
}

export type StudyState = ActiveStudy | StudyResult;
export type TimedAction = 'reveal' | 'correct' | 'incorrect' | 'expire' | 'finish';

export interface TimedCardClock {
  token: string;
  cardId: string;
  sessionStartedAt: number;
  expiresAt: number;
}

export const CARD_SECONDS = 15;
export const WARNING_SECONDS = 5;

export function startCardClock(study: ActiveStudy, cardId: string, now: number, token: string): TimedCardClock {
  return { token, cardId, sessionStartedAt: study.startedAt, expiresAt: now + CARD_SECONDS * 1000 };
}

export function remainingCardSeconds(clock: TimedCardClock, now: number): number {
  return Math.max(0, Math.ceil((clock.expiresAt - now) / 1000));
}

export function studySchedule(cards: readonly Flashcard[], deckId: string, now: number) {
  const ordered = cards
    .filter((card) => card.deckId === deckId)
    .sort((left, right) => left.nextReviewAt - right.nextReviewAt);
  return {
    dueCards: ordered.filter((card) => card.nextReviewAt <= now),
    nextReviewAt: ordered.find((card) => card.nextReviewAt > now)?.nextReviewAt,
  };
}

export function startStudy(library: Library, deckId: string, now: number, mode: StudyMode = 'normal'): Library {
  if (library.study?.status === 'active') {
    throw new LibraryValidationError('ابتدا جلسهٔ فعلی را تمام کنید.');
  }
  if (!library.decks.some((deck) => deck.id === deckId)) {
    throw new LibraryValidationError('مجموعهٔ مطالعه پیدا نشد.');
  }
  const { dueCards } = studySchedule(library.cards, deckId, now);
  if (dueCards.length === 0) {
    throw new LibraryValidationError('این مجموعه کارت آمادهٔ مرور ندارد.');
  }
  return {
    ...library,
    study: {
      status: 'active',
      mode,
      deckId,
      startedAt: now,
      settings: library.reviewSettings ?? { intervalUnit: 'day' },
      cardIds: dueCards.map((card) => card.id),
      answers: [],
      answerVisible: false,
    },
  };
}

function requireActiveStudy(library: Library): ActiveStudy {
  if (library.study?.status !== 'active') {
    throw new LibraryValidationError('جلسهٔ ناتمامی وجود ندارد.');
  }
  return library.study;
}

export function currentStudyCard(library: Library, study: ActiveStudy) {
  const cardId = study.cardIds[study.answers.length];
  return library.cards.find((card) => card.id === cardId && card.deckId === study.deckId);
}

export function showStudyAnswer(library: Library, cardId: string): Library {
  const study = requireActiveStudy(library);
  if (study.mode !== 'normal' || currentStudyCard(library, study)?.id !== cardId) {
    throw new LibraryValidationError('کارت فعلی تغییر کرده است.');
  }
  return { ...library, study: { ...study, answerVisible: true } };
}

export function studyTotals(answers: ActiveStudy['answers']) {
  const correct = answers.filter((answer) => answer.isCorrect).length;
  return {
    correct,
    incorrect: answers.length - correct,
    boxesChanged: answers.filter((answer) => answer.boxChanged).length,
    timedOut: answers.filter((answer) => answer.timedOut).length,
  };
}

export function finishStudy(library: Library, now: number): Library {
  const study = requireActiveStudy(library);
  return {
    ...library,
    study: {
      status: 'complete',
      mode: study.mode,
      deckId: study.deckId,
      durationMs: Math.max(0, now - study.startedAt),
      ...studyTotals(study.answers),
    },
  };
}

function recordAnswer(
  library: Library,
  study: ActiveStudy,
  card: Flashcard,
  isCorrect: boolean,
  now: number,
  timedOut = false,
): Library {
  const reviewed = reviewFlashcard(card, isCorrect, now, study.settings);
  const answer: StudyAnswer = { isCorrect, boxChanged: card.box !== reviewed.box };
  if (timedOut) answer.timedOut = true;
  const answers = [...study.answers, answer];
  const nextStudy = { ...study, answers, answerVisible: false };
  delete nextStudy.clock;
  const updated: Library = {
    ...library,
    cards: library.cards.map((item) => item.id === reviewed.id ? reviewed : item),
    study: nextStudy,
  };
  return answers.length === study.cardIds.length ? finishStudy(updated, now) : updated;
}

export function answerStudyCard(library: Library, cardId: string, isCorrect: boolean, now: number): Library {
  const study = requireActiveStudy(library);
  const card = currentStudyCard(library, study);
  if (study.mode !== 'normal' || !study.answerVisible || card?.id !== cardId) {
    throw new LibraryValidationError('ابتدا پاسخ کارت فعلی را نمایش دهید.');
  }
  return recordAnswer(library, study, card, isCorrect, now);
}

export function registerCardClock(library: Library, clock: TimedCardClock): Library {
  const study = library.study;
  if (study?.status !== 'active' || study.mode !== 'timed'
    || study.startedAt !== clock.sessionStartedAt || currentStudyCard(library, study)?.id !== clock.cardId
    || study.clock?.token === clock.token) {
    return library;
  }
  return { ...library, study: { ...study, clock } };
}

export function applyTimedAction(library: Library, clock: TimedCardClock, action: TimedAction, now: number): Library {
  const study = library.study;
  if (study?.status !== 'active' || study.mode !== 'timed' || study.startedAt !== clock.sessionStartedAt
    || study.clock?.token !== clock.token || study.clock?.expiresAt !== clock.expiresAt) {
    return library;
  }
  const card = currentStudyCard(library, study);
  if (card?.id !== clock.cardId) {
    return library;
  }

  if (now >= clock.expiresAt) {
    const expired = recordAnswer(library, study, card, false, clock.expiresAt, true);
    return action === 'finish' && expired.study?.status === 'active' ? finishStudy(expired, now) : expired;
  }

  switch (action) {
    case 'expire':
      return library;
    case 'finish':
      return finishStudy(library, now);
    case 'reveal':
      return { ...library, study: { ...study, answerVisible: true } };
    case 'correct':
    case 'incorrect':
      if (!study.answerVisible) {
        throw new LibraryValidationError('ابتدا پاسخ کارت فعلی را نمایش دهید.');
      }
      return recordAnswer(library, study, card, action === 'correct', now);
  }
}

export function reconcileStudyCards(library: Library, now: number): Library {
  const study = library.study;
  if (study?.status !== 'active') return library;
  const answeredCount = study.answers.length;
  const remaining = study.cardIds.slice(answeredCount);
  const available = new Set(library.cards.filter((card) => card.deckId === study.deckId).map((card) => card.id));
  const pending = remaining.filter((id) => available.has(id));
  if (pending.length === remaining.length) return library;
  if (pending.length === 0) return finishStudy(library, now);
  const sameCard = pending[0] === remaining[0];
  const nextStudy = {
    ...study,
    cardIds: [...study.cardIds.slice(0, answeredCount), ...pending],
    answerVisible: study.answerVisible && sameCard,
  };
  if (!sameCard) delete nextStudy.clock;
  return { ...library, study: nextStudy };
}
