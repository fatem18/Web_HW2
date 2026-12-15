import { LibraryValidationError } from './library.ts';
import type { Library, LibraryData } from './library.ts';
import { decodeLibrary } from './library-storage.ts';

const EXPORT_VERSION = 1;

function copyLibraryData(library: LibraryData): LibraryData {
  return {
    decks: library.decks.map(({ id, name }) => ({ id, name })),
    cards: library.cards.map(({ id, deckId, question, answer, box, nextReviewAt }) =>
      ({ id, deckId, question, answer, box, nextReviewAt })),
    clozeNotes: library.clozeNotes.map(({ id, deckId, text, cardIds }) => ({ id, deckId, text, cardIds: [...cardIds] })),
  };
}

export function exportLibraryJson(library: LibraryData): string {
  return JSON.stringify({ version: EXPORT_VERSION, ...copyLibraryData(library) }, null, 2) + '\n';
}

export function parseLibraryImport(text: string): LibraryData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new LibraryValidationError('فایل انتخاب‌شده JSON معتبر نیست.');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new LibraryValidationError('ساختار فایل مجموعه‌ها و کارت‌ها معتبر نیست.');
  }

  const { version, decks, cards, clozeNotes } = parsed as Record<string, unknown>;
  if (version !== undefined && version !== EXPORT_VERSION) {
    throw new LibraryValidationError('نسخهٔ این فایل JSON پشتیبانی نمی‌شود.');
  }
  const decoded = decodeLibrary({ decks, cards, clozeNotes });
  if (decoded.issue) {
    throw new LibraryValidationError('ساختار فایل یا یکی از مجموعه‌ها و کارت‌ها معتبر نیست.');
  }
  return copyLibraryData(decoded.library);
}

export function replaceLibraryData(current: Library, incoming: LibraryData): Library {
  const { decks, cards, clozeNotes } = incoming;
  return { ...current, decks, cards, clozeNotes, study: undefined };
}
