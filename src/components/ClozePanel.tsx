import { useState } from 'react';
import type { ClozeNote } from '../domain/cloze';
import type { Flashcard } from '../domain/types';

interface ClozePanelProps {
  notes: readonly ClozeNote[];
  cards: readonly Flashcard[];
  onSave: (text: string, id?: string) => string | null;
  onDelete: (id: string) => string | null;
}

export function ClozePanel({ notes, cards, onSave, onDelete }: ClozePanelProps) {
  const [editor, setEditor] = useState<{ id?: string; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cardsById = new Map(cards.map((card) => [card.id, card]));

  function openEditor(note?: ClozeNote) {
    setEditor(note ? { id: note.id, text: note.text } : { text: '' });
    setError(null);
  }

  return (
    <section className="cloze-panel" aria-labelledby="cloze-title">
      <div className="section-header">
        <h3 id="cloze-title">کارت‌های جای خالی</h3>
        <button type="button" className="primary" onClick={() => openEditor()}>کارت جای خالی جدید</button>
      </div>

      {editor && (
        <form className="editor" onSubmit={(event) => {
          event.preventDefault();
          const validationError = onSave(editor.text, editor.id);
          setError(validationError);
          if (!validationError) setEditor(null);
        }}>
          <label htmlFor="cloze-text">متن دارای جای خالی</label>
          <p id="cloze-hint" className="empty cloze-hint">عبارت هر جای خالی را داخل <code dir="ltr">[[عبارت]]</code> بنویسید.</p>
          <textarea id="cloze-text" dir="auto" rows={3} value={editor.text} required autoFocus
            aria-describedby="cloze-hint" onChange={(event) => {
              setEditor({ ...editor, text: event.target.value });
              setError(null);
            }} />
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="actions">
            <button type="submit" className="primary">ذخیرهٔ متن جای خالی</button>
            <button type="button" onClick={() => setEditor(null)}>انصراف</button>
          </div>
        </form>
      )}

      {notes.length === 0 ? <p className="empty">این مجموعه هنوز کارت جای خالی ندارد.</p> : (
        <ul className="card-list">
          {notes.map((note) => (
            <li className="cloze-note" key={note.id}>
              <ul className="card-list cloze-questions">
                {note.cardIds.map((id) => {
                  const card = cardsById.get(id);
                  return card && (
                    <li className="flashcard" key={card.id}>
                      <p className="question" dir="auto">{card.question}</p>
                      <details>
                        <summary>نمایش پاسخ</summary>
                        <p className="answer" dir="auto">{card.answer}</p>
                      </details>
                    </li>
                  );
                })}
              </ul>
              <div className="actions">
                <button type="button" onClick={() => openEditor(note)}>ویرایش متن جای خالی</button>
                <button type="button" className="danger" onClick={() => {
                  if (!onDelete(note.id) && editor?.id === note.id) setEditor(null);
                }}>حذف متن و کارت‌هایش</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
