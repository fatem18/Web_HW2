import { useEffect, useRef, useState } from 'react';
import { searchCards } from '../domain/card-search';
import type { DueFilter } from '../domain/card-search';
import { LibraryValidationError } from '../domain/library';
import type { LibraryData } from '../domain/library';
import { exportLibraryJson, parseLibraryImport } from '../domain/library-json';

interface AllCardsPageProps {
  library: LibraryData;
  now: number;
  onImport: (data: LibraryData) => string | null;
}

const numbers = new Intl.NumberFormat('fa-IR');

export function AllCardsPage({ library, now, onImport }: AllCardsPageProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<DueFilter>('all');
  const [importing, setImporting] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const pendingImport = useRef<AbortController | null>(null);
  const cards = searchCards(library.cards, query, filter, now);
  const decksById = new Map(library.decks.map((deck) => [deck.id, deck.name]));

  useEffect(() => () => pendingImport.current?.abort(), []);

  function downloadExport() {
    const blob = new Blob([exportLibraryJson(library)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'leitner-library.json';
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  async function importFile(file: File) {
    pendingImport.current?.abort();
    const request = new AbortController();
    pendingImport.current = request;
    setImporting(true);
    setMessage(null);

    try {
      const text = await file.text();
      if (request.signal.aborted) return;
      const data = parseLibraryImport(text);
      if (!window.confirm('مجموعه‌ها و کارت‌های فعلی با محتوای فایل جایگزین می‌شوند و جلسهٔ نیمه‌تمام پایان می‌یابد. ادامه می‌دهید؟')) {
        return;
      }

      const error = onImport(data);
      setMessage({ text: error ?? 'فایل وارد شد.', error: error !== null });
      if (error === null) {
        setQuery('');
        setFilter('all');
      }
    } catch (error) {
      if (!request.signal.aborted) {
        setMessage({
          text: error instanceof LibraryValidationError ? error.message : 'خواندن فایل ممکن نبود.',
          error: true,
        });
      }
    } finally {
      if (!request.signal.aborted) {
        pendingImport.current = null;
        setImporting(false);
      }
    }
  }

  return (
    <main>
      <div className="section-header all-cards-heading">
        <h1>همهٔ کارت‌ها</h1>
        <div className="actions">
          <button type="button" onClick={downloadExport}>خروجی JSON</button>
          <button type="button" className="primary" disabled={importing} onClick={() => fileInput.current?.click()}>
            {importing ? 'در حال خواندن فایل…' : 'ورود JSON'}
          </button>
          <input ref={fileInput} type="file" accept=".json,application/json" aria-label="فایل JSON" hidden
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void importFile(file);
            }} />
        </div>
      </div>

      {message && (
        <p className={message.error ? 'notice form-error' : 'notice'} role={message.error ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}

      <section className="panel all-cards-panel" aria-label="فهرست کارت‌ها">
        <div className="card-filters">
          <label>
            جست‌وجو در سؤال و جواب
            <input type="search" dir="auto" value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <label>
            وضعیت مرور
            <select value={filter} onChange={(event) => {
              const value = event.target.value;
              if (value === 'all' || value === 'due' || value === 'upcoming') setFilter(value);
            }}>
              <option value="all">همه</option>
              <option value="due">سررسیدشده</option>
              <option value="upcoming">سررسیدنشده</option>
            </select>
          </label>
        </div>

        <p className="empty" role="status">{numbers.format(cards.length)} کارت</p>
        {cards.length === 0 ? (
          <p className="empty">{library.cards.length === 0 ? 'هنوز کارتی وجود ندارد.' : 'کارتی با این جست‌وجو و فیلتر پیدا نشد.'}</p>
        ) : (
          <ul className="card-list">
            {cards.map((card) => (
              <li className="flashcard" key={card.id}>
                <p className="question" dir="auto">{card.question}</p>
                <p className="answer" dir="auto">{card.answer}</p>
                <div className="card-meta">
                  <bdi>{decksById.get(card.deckId)}</bdi>
                  <span>{card.nextReviewAt <= now ? 'سررسیدشده' : 'سررسیدنشده'}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
