import { useEffect, useState } from 'react';
import { AllCardsPage } from './components/AllCardsPage';
import { CardPanel } from './components/CardPanel';
import { SettingsPage } from './components/SettingsPage';
import { StudyPanel } from './components/StudyPanel';
import { ClozeTextError } from './domain/cloze';
import { addCard, addDeck, editCard, LibraryValidationError, removeCard, removeClozeNote, removeDeck, renameDeck, saveClozeNote } from './domain/library';
import type { Deck, Library } from './domain/library';
import { LIBRARY_STORAGE_KEY, loadLibrary, saveLibrary } from './domain/library-storage';
import { replaceLibraryData } from './domain/library-json';
import { answerStudyCard, applyTimedAction, currentStudyCard, finishStudy, reconcileStudyCards, registerCardClock, showStudyAnswer, startStudy, studySchedule } from './domain/study';
import type { StudyMode } from './domain/study';

const pages = ['decks', 'deck-cards', 'cards', 'study', 'settings'] as const;
type Page = (typeof pages)[number];

interface Navigation {
  page: Page;
  deckId?: string;
}

function readNavigation(fallback: Page = 'decks'): Navigation {
  const [path, query] = window.location.hash.slice(1).split('?', 2);
  return {
    page: pages.find((item) => item === path) ?? fallback,
    deckId: new URLSearchParams(query).get('deck') ?? undefined,
  };
}

interface DeckEditor {
  id?: string;
  name: string;
}

const numberFormat = new Intl.NumberFormat('fa-IR');
const reviewDateFormat = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short' });
const browserStorage = () => window.localStorage;

export default function App() {
  const [{ library, issue }, setState] = useState(() => loadLibrary(browserStorage));
  const [{ page: currentPage, deckId: selectedId }, setNavigation] = useState(
    () => readNavigation(library.study ? 'study' : 'decks'),
  );
  const [editor, setEditor] = useState<DeckEditor | null>(null);
  const [deckError, setDeckError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const selectedDeck = library.decks.find((deck) => deck.id === selectedId) ?? library.decks[0];
  const [now, setNow] = useState(Date.now);
  const [studyMode, setStudyMode] = useState<StudyMode>('normal');
  const schedule = selectedDeck ? studySchedule(library.cards, selectedDeck.id, now) : null;

  useEffect(() => {
    const syncNavigation = () => setNavigation(readNavigation());
    window.addEventListener('popstate', syncNavigation);
    window.addEventListener('hashchange', syncNavigation);
    return () => {
      window.removeEventListener('popstate', syncNavigation);
      window.removeEventListener('hashchange', syncNavigation);
    };
  }, []);

  function navigate(page: Page, deckId = selectedDeck?.id) {
    const query = deckId === undefined ? '' : '?' + new URLSearchParams({ deck: deckId }).toString();
    const hash = '#' + page + query;
    if (window.location.hash === hash) return;
    window.history.pushState(null, '', hash);
    setNavigation({ page, deckId });
  }

  useEffect(() => {
    let nextDue = Infinity;
    for (const card of library.cards) {
      if (card.nextReviewAt > now) nextDue = Math.min(nextDue, card.nextReviewAt);
    }
    const refresh = () => setNow(Date.now());
    const timer = Number.isFinite(nextDue)
      ? window.setTimeout(refresh, Math.min(2_147_483_647, Math.max(0, nextDue - Date.now())))
      : undefined;
    window.addEventListener('focus', refresh);
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [library.cards, now]);

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === LIBRARY_STORAGE_KEY || event.key === null) {
        setState(loadLibrary(browserStorage));
        setNow(Date.now());
      }
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  const counts = new Map<string, { total: number; due: number }>();
  for (const card of library.cards) {
    const count = counts.get(card.deckId) ?? { total: 0, due: 0 };
    count.total += 1;
    count.due += Number(card.nextReviewAt <= now);
    counts.set(card.deckId, count);
  }

  function apply(update: (current: Library) => Library): string | null {
    const saved = loadLibrary(browserStorage);
    if (saved.issue === 'unavailable') {
      return 'تغییرات ذخیره نشد. دسترسی مرورگر به ذخیره‌سازی محلی را بررسی کنید.';
    }
    let next: Library;
    try {
      next = reconcileStudyCards(update(saved.library), Date.now());
    } catch (error) {
      if (error instanceof LibraryValidationError || error instanceof ClozeTextError) {
        return error.message;
      }
      throw error;
    }

    if (next === saved.library) {
      setState(saved);
      return null;
    }
    if (!saveLibrary(next, browserStorage)) {
      return 'تغییرات ذخیره نشد. دسترسی مرورگر به ذخیره‌سازی محلی را بررسی کنید.';
    }
    setState({ library: next, issue: null });
    setNow(Date.now());
    setActionError(null);
    return null;
  }

  function openDeckEditor(deck?: Deck) {
    setEditor(deck ? { id: deck.id, name: deck.name } : { name: '' });
    setDeckError(null);
  }

  function saveDeck(draft: DeckEditor) {
    const id = draft.id ?? crypto.randomUUID();
    const error = apply((current) => draft.id
      ? renameDeck(current, id, draft.name)
      : addDeck(current, id, draft.name));
    setDeckError(error);
    if (!error) {
      navigate('decks', id);
      setEditor(null);
    }
  }

  function deleteDeck(deck: Deck) {
    if (window.confirm(`مجموعهٔ «${deck.name}» و همهٔ کارت‌های آن حذف شوند؟`)) {
      const error = apply((current) => removeDeck(current, deck.id));
      setActionError(error);
      if (!error && editor?.id === deck.id) {
        setEditor(null);
      }
    }
  }

  const study = library.study;
  let studyPanel = null;
  if (study) {
    const runStudyAction = (update: (current: Library) => Library) => setActionError(apply(update));
    const deckName = library.decks.find((deck) => deck.id === study.deckId)?.name ?? '';
    const card = study.status === 'active' ? currentStudyCard(library, study) : undefined;
    const timedCardKey = study.status === 'active' && study.mode === 'timed'
      ? `${study.startedAt}:${card?.id}`
      : undefined;
    studyPanel = <StudyPanel key={timedCardKey} study={study} deckName={deckName} error={actionError}
      card={card}
      onReveal={() => {
        if (card) runStudyAction((current) => showStudyAnswer(current, card.id));
      }}
      onAnswer={(cardId, isCorrect) => runStudyAction((current) => answerStudyCard(current, cardId, isCorrect, Date.now()))}
      visible={currentPage === 'study'}
      onStartClock={(clock) => {
        const error = apply((current) => registerCardClock(current, clock));
        setActionError(error);
        return error === null;
      }}
      onTimedAction={(clock, action, at) => runStudyAction((current) => applyTimedAction(current, clock, action, at))}
      onExit={() => {
        if (study.status === 'active') {
          runStudyAction((current) => finishStudy(current, Date.now()));
        } else {
          const error = apply((current) => ({ ...current, study: undefined }));
          setActionError(error);
          if (!error) {
            navigate('decks', study.deckId);
          }
        }
      }}
    />;
  }

  const deckPage = (
    <main>
      <h1>جعبهٔ لایتنر</h1>
      {issue === 'invalid' && <p className="notice" role="status">برخی داده‌های ذخیره‌شده خوانده نشدند. داده‌های معتبر نمایش داده می‌شوند.</p>}
      {issue === 'unavailable' && <p className="notice" role="status">ذخیره‌سازی محلی در دسترس نیست.</p>}
      {actionError && <p className="notice form-error" role="alert">{actionError}</p>}

      <div className="library-layout">
        <section className="panel" aria-labelledby="decks-title">
          <div className="section-header">
            <h2 id="decks-title">مجموعه‌ها</h2>
            <button type="button" className="primary" onClick={() => openDeckEditor()}>مجموعهٔ جدید</button>
          </div>

          {editor && (
            <form className="editor" onSubmit={(event) => {
              event.preventDefault();
              saveDeck(editor);
            }}>
              <label htmlFor="deck-name">{editor.id ? 'نام جدید مجموعه' : 'نام مجموعه'}</label>
              <input id="deck-name" autoFocus dir="auto" value={editor.name} onChange={(event) => {
                setEditor({ ...editor, name: event.target.value });
                setDeckError(null);
              }} required />
              {deckError && <p className="form-error" role="alert">{deckError}</p>}
              <div className="actions">
                <button className="primary" type="submit">ذخیرهٔ مجموعه</button>
                <button type="button" onClick={() => setEditor(null)}>انصراف</button>
              </div>
            </form>
          )}

          {library.decks.length === 0 ? <p className="empty">برای شروع یک مجموعه بسازید.</p> : (
            <ul className="deck-list">
              {library.decks.map((deck) => {
                const { total = 0, due = 0 } = counts.get(deck.id) ?? {};
                return (
                  <li key={deck.id}>
                    <button className="deck-option" type="button" aria-pressed={selectedDeck?.id === deck.id}
                      onClick={() => {
                        setEditor(null);
                        navigate('decks', deck.id);
                      }}>
                      <span className="deck-name" dir="auto">{deck.name}</span>
                      <span className="deck-counts">{numberFormat.format(total)} کارت · {numberFormat.format(due)} آمادهٔ مرور</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {selectedDeck && schedule && (
          <section className="panel study-launcher" aria-labelledby="study-launch-title">
            <h2 id="study-launch-title">مرور مجموعه</h2>
            <p dir="auto">{selectedDeck.name}</p>
            {schedule.dueCards.length > 0 ? (
              <p>{numberFormat.format(schedule.dueCards.length)} کارت آمادهٔ مرور</p>
            ) : (
              <div>
                <p>کارت آمادهٔ مرور نیست.</p>
                {schedule.nextReviewAt !== undefined && (
                  <p>نزدیک‌ترین مرور: {reviewDateFormat.format(schedule.nextReviewAt)}</p>
                )}
              </div>
            )}
            <label className="study-mode">
              <input type="checkbox" checked={studyMode === 'timed'}
                onChange={(event) => setStudyMode(event.target.checked ? 'timed' : 'normal')} />
              مطالعهٔ زمان‌دار (۱۵ ثانیه برای هر کارت)
            </label>
            <button type="button" className="primary" disabled={study?.status !== 'active' && schedule.dueCards.length === 0}
              onClick={() => {
                if (study?.status === 'active') {
                  navigate('study', study.deckId);
                  return;
                }
                const error = apply((current) => startStudy(current, selectedDeck.id, Date.now(), studyMode));
                setActionError(error);
                if (!error) navigate('study');
              }}>
              {study?.status === 'active' ? 'ادامهٔ جلسهٔ فعلی' : 'شروع مطالعه'}
            </button>
          </section>
        )}
      </div>
    </main>
  );

  return (
    <>
      <nav className="app-nav" aria-label="صفحه‌های برنامه">
        <button type="button" aria-current={currentPage === 'decks' ? 'page' : undefined}
          onClick={() => navigate('decks')}>مجموعه‌ها</button>
        <button type="button" aria-current={currentPage === 'deck-cards' ? 'page' : undefined}
          onClick={() => navigate('deck-cards')}>فلش‌کارت‌های مجموعه</button>
        <button type="button" aria-current={currentPage === 'cards' ? 'page' : undefined}
          onClick={() => navigate('cards')}>همهٔ کارت‌ها</button>
        <button type="button" aria-current={currentPage === 'settings' ? 'page' : undefined}
          onClick={() => navigate('settings')}>تنظیمات</button>
        <button type="button" aria-current={currentPage === 'study' ? 'page' : undefined}
          onClick={() => navigate('study', study?.deckId)}>
          {study?.status === 'complete' ? 'نتیجهٔ جلسه' : 'جلسهٔ مطالعه'}
        </button>
      </nav>
      {studyPanel && <div hidden={currentPage !== 'study'}>{studyPanel}</div>}
      {currentPage === 'decks' && deckPage}
      {currentPage === 'study' && !study && (
        <main className="study-layout">
          <h1>جلسهٔ مطالعه</h1>
          <section className="panel">
            <p>برای شروع مرور، یک مجموعه انتخاب کنید.</p>
            <button type="button" onClick={() => navigate('decks')}>رفتن به مجموعه‌ها</button>
          </section>
        </main>
      )}
      {currentPage === 'deck-cards' && (
        <main className="deck-cards-page">
          <h1>فلش‌کارت‌های مجموعه</h1>
          {actionError && <p className="notice form-error" role="alert">{actionError}</p>}
          {selectedDeck ? (
            <>
              <label className="deck-picker">
                انتخاب مجموعه
                <select value={selectedDeck.id} onChange={(event) => {
                  setActionError(null);
                  navigate('deck-cards', event.target.value);
                }}>
                  {library.decks.map((deck) => <option key={deck.id} value={deck.id}>{deck.name}</option>)}
                </select>
              </label>
              <CardPanel key={selectedDeck.id}
                deck={selectedDeck}
                cards={library.cards.filter((card) => card.deckId === selectedDeck.id)}
                clozeNotes={library.clozeNotes.filter((note) => note.deckId === selectedDeck.id)}
                onSaveCloze={(text, noteId) => apply((current) => saveClozeNote(
                  current,
                  { id: noteId ?? crypto.randomUUID(), deckId: selectedDeck.id, text },
                  Date.now(),
                  () => crypto.randomUUID(),
                ))}
                onDeleteCloze={(noteId) => {
                  const error = apply((current) => removeClozeNote(current, noteId));
                  setActionError(error);
                  return error;
                }}
                onRenameDeck={() => {
                  openDeckEditor(selectedDeck);
                  navigate('decks');
                }}
                onDeleteDeck={() => deleteDeck(selectedDeck)}
                onSave={(content, cardId) => apply((current) => cardId
                  ? editCard(current, cardId, content)
                  : addCard(current, { ...content, id: crypto.randomUUID(), deckId: selectedDeck.id }, Date.now()))}
                onDelete={(cardId) => {
                  const error = apply((current) => removeCard(current, cardId));
                  setActionError(error);
                  return error;
                }}
              />
            </>
          ) : (
            <section className="panel">
              <p>برای افزودن کارت، ابتدا یک مجموعه بسازید.</p>
              <button type="button" onClick={() => navigate('decks')}>رفتن به مجموعه‌ها</button>
            </section>
          )}
        </main>
      )}
      {currentPage === 'settings' && <SettingsPage intervalUnit={library.reviewSettings?.intervalUnit ?? 'day'}
        storageIssue={issue}
        onIntervalChange={(intervalUnit) => apply((current) => ({ ...current, reviewSettings: { intervalUnit } }))} />}
      {currentPage === 'cards' && <AllCardsPage library={library} now={now}
        onImport={(data) => apply((current) => replaceLibraryData(current, data))} />}
    </>
  );
}
