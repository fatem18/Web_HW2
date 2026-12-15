import { clozeQuestion, ClozeTextError, parseCloze } from './cloze.ts';
import type { ClozeNote } from './cloze.ts';
import { deckNameKey } from './library.ts';
import type { Deck, Library } from './library.ts';
import type { StudyState } from './study.ts';
import type { Flashcard, ReviewSettings } from './types';

export const LIBRARY_STORAGE_KEY = 'hw2.leitner.library.v1';

interface LibraryStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

type StorageProvider = () => LibraryStorage;

interface LibraryLoad {
  library: Library;
  issue: 'invalid' | 'unavailable' | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isNonBlank(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isDeck(value: unknown): value is Deck {
  return isRecord(value) && isNonBlank(value.id) && isNonBlank(value.name);
}

function isCard(value: unknown): value is Flashcard {
  if (!isRecord(value)) {
    return false;
  }
  const { id, deckId, question, answer, box, nextReviewAt } = value;
  return isNonBlank(id) && isNonBlank(deckId) && isNonBlank(question) && isNonBlank(answer)
    && (box === 1 || box === 2 || box === 3 || box === 4 || box === 5)
    && isNonNegativeInteger(nextReviewAt) && nextReviewAt <= 8_640_000_000_000_000;
}

export function loadLibrary(getStorage: StorageProvider): LibraryLoad {
  const empty: Library = { decks: [], cards: [], clozeNotes: [] };
  let raw: string | null;
  try {
    raw = getStorage().getItem(LIBRARY_STORAGE_KEY);
  } catch {
    return { library: empty, issue: 'unavailable' };
  }

  if (raw === null) {
    return { library: empty, issue: null };
  }

  let saved: unknown;
  try {
    saved = JSON.parse(raw);
  } catch {
    return { library: empty, issue: 'invalid' };
  }
  return decodeLibrary(saved);
}

export function decodeLibrary(saved: unknown): LibraryLoad {
  if (!isRecord(saved) || !Array.isArray(saved.decks) || !Array.isArray(saved.cards)) {
    return { library: { decks: [], cards: [], clozeNotes: [] }, issue: 'invalid' };
  }

  const deckIds = new Set<string>();
  const deckNames = new Set<string>();
  const decks = saved.decks.filter((deck: unknown): deck is Deck => {
    if (!isDeck(deck) || deckIds.has(deck.id) || deckNames.has(deckNameKey(deck.name))) {
      return false;
    }
    deckIds.add(deck.id);
    deckNames.add(deckNameKey(deck.name));
    return true;
  });

  const cardIds = new Set<string>();
  const cards = saved.cards.filter((card: unknown): card is Flashcard => {
    if (!isCard(card) || cardIds.has(card.id) || !deckIds.has(card.deckId)) {
      return false;
    }
    cardIds.add(card.id);
    return true;
  });

  const savedNotes: unknown[] = Array.isArray(saved.clozeNotes) ? saved.clozeNotes : [];
  const cardsById = new Map(cards.map((card) => [card.id, card]));
  const noteIds = new Set<string>();
  const ownedCards = new Set<string>();
  const clozeNotes = savedNotes.filter((note): note is ClozeNote => {
    if (!isClozeNote(note, cardsById) || noteIds.has(note.id) || note.cardIds.some((id) => ownedCards.has(id))) {
      return false;
    }
    noteIds.add(note.id);
    note.cardIds.forEach((id) => ownedCards.add(id));
    return true;
  });

  const study = readStudy(saved.study, deckIds, cardsById);
  const reviewSettings = isReviewSettings(saved.reviewSettings) ? saved.reviewSettings : undefined;
  const hasInvalidEntries = (saved.study !== undefined && !study)
    || (saved.reviewSettings !== undefined && !reviewSettings)
    || decks.length !== saved.decks.length
    || cards.length !== saved.cards.length
    || clozeNotes.length !== savedNotes.length
    || (saved.clozeNotes !== undefined && !Array.isArray(saved.clozeNotes));
  const library: Library = { decks, cards, clozeNotes };
  if (study) library.study = study;
  if (reviewSettings) library.reviewSettings = reviewSettings;
  return { library, issue: hasInvalidEntries ? 'invalid' : null };
}

function isClozeNote(value: unknown, cards: ReadonlyMap<string, Flashcard>): value is ClozeNote {
  if (!isRecord(value) || !isNonBlank(value.id) || !isNonBlank(value.deckId) || !isNonBlank(value.text)) {
    return false;
  }
  const { cardIds, deckId, text } = value;
  if (!Array.isArray(cardIds) || !cardIds.every(isNonBlank) || new Set(cardIds).size !== cardIds.length) {
    return false;
  }
  try {
    const parsed = parseCloze(text);
    return parsed.answers.length === cardIds.length && cardIds.every((id, index) => {
      const card = cards.get(id);
      return card?.deckId === deckId && card.answer === parsed.answers[index]
        && card.question === clozeQuestion(parsed, index);
    });
  } catch (error) {
    if (error instanceof ClozeTextError) {
      return false;
    }
    throw error;
  }
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isReviewSettings(value: unknown): value is ReviewSettings {
  return isRecord(value) && (value.intervalUnit === 'day' || value.intervalUnit === 'minute');
}

function readStudy(value: unknown, deckIds: ReadonlySet<string>, cards: ReadonlyMap<string, Flashcard>): StudyState | undefined {
  if (!isRecord(value)) return undefined;
  const mode = value.mode === undefined ? 'normal' : value.mode;
  const study: Record<string, unknown> = { ...value, mode };
  if (study.status === 'complete' && mode === 'normal' && study.timedOut === undefined) {
    study.timedOut = 0;
  }
  return isStudy(study, deckIds, cards) ? study : undefined;
}

function isStudy(value: unknown, deckIds: ReadonlySet<string>, cards: ReadonlyMap<string, Flashcard>): value is StudyState {
  if (!isRecord(value) || typeof value.deckId !== 'string' || !deckIds.has(value.deckId)) {
    return false;
  }
  if (value.mode !== 'normal' && value.mode !== 'timed') return false;
  if (value.status === 'complete') {
    const { correct, incorrect, boxesChanged, durationMs, timedOut } = value;
    return isNonNegativeInteger(correct) && isNonNegativeInteger(incorrect)
      && isNonNegativeInteger(boxesChanged) && boxesChanged <= correct + incorrect
      && isNonNegativeInteger(durationMs) && isNonNegativeInteger(timedOut)
      && timedOut <= incorrect && (value.mode === 'timed' || timedOut === 0);
  }
  const { status, deckId, startedAt, settings, cardIds, answers, answerVisible, clock } = value;
  return status === 'active' && isNonNegativeInteger(startedAt) && isReviewSettings(settings)
    && typeof answerVisible === 'boolean'
    && Array.isArray(cardIds) && new Set(cardIds).size === cardIds.length
    && cardIds.every(isNonBlank)
    && Array.isArray(answers) && answers.length < cardIds.length
    && cardIds.slice(answers.length).every((id) => cards.get(id)?.deckId === deckId)
    && (clock === undefined || (value.mode === 'timed' && isRecord(clock)
      && isNonBlank(clock.token) && clock.cardId === cardIds[answers.length]
      && clock.sessionStartedAt === startedAt
      && isNonNegativeInteger(clock.expiresAt) && clock.expiresAt >= startedAt))
    && answers.every((answer: unknown) => isRecord(answer)
      && typeof answer.isCorrect === 'boolean' && typeof answer.boxChanged === 'boolean'
      && (answer.timedOut === undefined
        || (value.mode === 'timed' && answer.timedOut === true && !answer.isCorrect)));
}

export function saveLibrary(library: Library, getStorage: StorageProvider): boolean {
  try {
    getStorage().setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library));
    return true;
  } catch {
    return false;
  }
}
