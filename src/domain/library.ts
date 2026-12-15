import { clozeQuestion, matchClozeGaps, parseCloze } from './cloze.ts';
import type { ClozeNote } from './cloze.ts';
import type { StudyState } from './study.ts';
import type { Flashcard, ReviewSettings } from './types';
import { createFlashcard } from './leitner.ts';

export interface Deck {
  id: string;
  name: string;
}

export interface LibraryData {
  decks: readonly Deck[];
  cards: readonly Flashcard[];
  clozeNotes: readonly ClozeNote[];
}

export interface Library extends LibraryData {
  study?: StudyState;
  reviewSettings?: ReviewSettings;
}

export type CardContent = Pick<Flashcard, 'question' | 'answer'>;

export class LibraryValidationError extends Error {}

export function deckNameKey(name: string): string {
  return name.trim().toLowerCase();
}

function validateDeckName(library: Library, name: string, exceptId?: string): string {
  const cleanName = name.trim();
  if (!cleanName) {
    throw new LibraryValidationError('نام مجموعه را وارد کنید.');
  }
  const key = deckNameKey(cleanName);
  if (library.decks.some((deck) => deck.id !== exceptId && deckNameKey(deck.name) === key)) {
    throw new LibraryValidationError('مجموعه‌ای با این نام وجود دارد.');
  }
  return cleanName;
}

function cleanCardContent(content: CardContent): CardContent {
  const question = content.question.trim();
  const answer = content.answer.trim();
  if (!question || !answer) {
    throw new LibraryValidationError('سؤال و پاسخ کارت را وارد کنید.');
  }
  return { question, answer };
}

export function addDeck(library: Library, id: string, name: string): Library {
  const deck = { id, name: validateDeckName(library, name) };
  return { ...library, decks: [...library.decks, deck] };
}

export function renameDeck(library: Library, id: string, name: string): Library {
  const cleanName = validateDeckName(library, name, id);
  const decks = library.decks.map((deck) => (deck.id === id ? { ...deck, name: cleanName } : deck));
  return { ...library, decks };
}

export function removeDeck(library: Library, id: string): Library {
  return {
    ...library,
    ...(library.study?.deckId === id ? { study: undefined } : {}),
    decks: library.decks.filter((deck) => deck.id !== id),
    cards: library.cards.filter((card) => card.deckId !== id),
    clozeNotes: library.clozeNotes.filter((note) => note.deckId !== id),
  };
}

export function addCard(
  library: Library,
  fields: CardContent & { id: string; deckId: string },
  createdAt: number,
): Library {
  if (!library.decks.some((deck) => deck.id === fields.deckId)) {
    throw new LibraryValidationError('مجموعهٔ این کارت پیدا نشد.');
  }
  const card = createFlashcard({ ...fields, ...cleanCardContent(fields) }, createdAt);
  return { ...library, cards: [...library.cards, card] };
}

export function editCard(library: Library, id: string, content: CardContent): Library {
  checkStandaloneCard(library, id);
  const cleanContent = cleanCardContent(content);
  const cards = library.cards.map((card) => (card.id === id ? { ...card, ...cleanContent } : card));
  return { ...library, cards };
}

export function removeCard(library: Library, id: string): Library {
  checkStandaloneCard(library, id);
  return { ...library, cards: library.cards.filter((card) => card.id !== id) };
}

function checkStandaloneCard(library: Library, id: string) {
  if (library.clozeNotes.some((note) => note.cardIds.includes(id))) {
    throw new LibraryValidationError('برای تغییر این کارت، متن جای خالی را ویرایش کنید.');
  }
}

export function saveClozeNote(
  library: Library,
  draft: Omit<ClozeNote, 'cardIds'>,
  createdAt: number,
  createId: () => string,
): Library {
  const previous = library.clozeNotes.find((note) => note.id === draft.id);
  if (!library.decks.some((deck) => deck.id === draft.deckId) || (previous && previous.deckId !== draft.deckId)) {
    throw new LibraryValidationError('مجموعهٔ این کارت پیدا نشد.');
  }
  const text = draft.text.trim();
  const parsed = parseCloze(text);
  const previousIds = new Set(previous?.cardIds);
  const previousCards = new Map(
    library.cards.filter((card) => previousIds.has(card.id)).map((card) => [card.id, card]),
  );
  const matches = previous ? matchClozeGaps(parseCloze(previous.text), parsed) : [];
  const cards = parsed.answers.map((answer, index) => {
    const previousIndex = matches[index];
    const previousCard = previous && previousIndex !== undefined
      ? previousCards.get(previous.cardIds[previousIndex])
      : undefined;
    const question = clozeQuestion(parsed, index);

    return previousCard
      ? { ...previousCard, question, answer }
      : createFlashcard({ id: createId(), deckId: draft.deckId, question, answer }, createdAt);
  });
  const note: ClozeNote = { ...draft, text, cardIds: cards.map((card) => card.id) };
  return {
    ...library,
    cards: [...library.cards.filter((card) => !previousIds.has(card.id)), ...cards],
    clozeNotes: previous
      ? library.clozeNotes.map((current) => current.id === note.id ? note : current)
      : [...library.clozeNotes, note],
  };
}

export function removeClozeNote(library: Library, id: string): Library {
  const cardIds = new Set(library.clozeNotes.find((note) => note.id === id)?.cardIds);
  return {
    ...library,
    cards: library.cards.filter((card) => !cardIds.has(card.id)),
    clozeNotes: library.clozeNotes.filter((note) => note.id !== id),
  };
}
