import { ClozePanel } from './ClozePanel';
import type { ClozeNote } from '../domain/cloze';
import { useState } from 'react';
import type { CardContent, Deck } from '../domain/library';
import type { Flashcard } from '../domain/types';

interface CardEditor extends CardContent {
  id?: string;
}

interface CardPanelProps {
  deck: Deck;
  cards: readonly Flashcard[];
  clozeNotes: readonly ClozeNote[];
  onRenameDeck: () => void;
  onDeleteDeck: () => void;
  onSave: (content: CardContent, cardId?: string) => string | null;
  onDelete: (cardId: string) => string | null;
  onSaveCloze: (text: string, noteId?: string) => string | null;
  onDeleteCloze: (noteId: string) => string | null;
}

export function CardPanel(props: CardPanelProps) {
  const { deck, cards, clozeNotes, onRenameDeck, onDeleteDeck, onSave, onDelete, onSaveCloze, onDeleteCloze } = props;
  const clozeCardIds = new Set(clozeNotes.flatMap((note) => note.cardIds));
  const ordinaryCards = cards.filter((card) => !clozeCardIds.has(card.id));
  const [editor, setEditor] = useState<CardEditor | null>(null);
  const [error, setError] = useState<string | null>(null);

  function openEditor(card?: Flashcard) {
    setEditor(card ? { id: card.id, question: card.question, answer: card.answer } : { question: '', answer: '' });
    setError(null);
  }

  return (
    <section className="panel" aria-labelledby="cards-title">
      <div className="section-header">
        <h2 id="cards-title" dir="auto">{deck.name}</h2>
        <div className="actions">
          <button type="button" onClick={onRenameDeck}>ویرایش مجموعه</button>
          <button type="button" className="danger" onClick={onDeleteDeck}>حذف مجموعه</button>
        </div>
      </div>
      <div className="section-header card-heading">
        <h3>فلش‌کارت‌ها</h3>
        <button type="button" className="primary" onClick={() => openEditor()}>کارت جدید</button>
      </div>

      {editor && (
        <form className="editor" onSubmit={(event) => {
          event.preventDefault();
          const validationError = onSave(editor, editor.id);
          setError(validationError);
          if (!validationError) {
            setEditor(null);
          }
        }}>
          <label htmlFor="card-question">سؤال</label>
          <textarea id="card-question" autoFocus dir="auto" rows={2} value={editor.question} onChange={(event) => {
            setEditor({ ...editor, question: event.target.value });
            setError(null);
          }} required />
          <label htmlFor="card-answer">پاسخ</label>
          <textarea id="card-answer" dir="auto" rows={2} value={editor.answer} onChange={(event) => {
            setEditor({ ...editor, answer: event.target.value });
            setError(null);
          }} required />
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="actions">
            <button className="primary" type="submit">ذخیرهٔ کارت</button>
            <button type="button" onClick={() => setEditor(null)}>انصراف</button>
          </div>
        </form>
      )}

      {ordinaryCards.length === 0 ? <p className="empty">این مجموعه هنوز کارت معمولی ندارد.</p> : (
        <ul className="card-list">
          {ordinaryCards.map((card) => (
            <li className="flashcard" key={card.id}>
              <p className="question" dir="auto">{card.question}</p>
              <p className="answer" dir="auto">{card.answer}</p>
              <div className="actions">
                <button type="button" onClick={() => openEditor(card)}>ویرایش کارت</button>
                <button type="button" className="danger" onClick={() => {
                  const deleteError = onDelete(card.id);
                  if (!deleteError && editor?.id === card.id) {
                    setEditor(null);
                  }
                }}>حذف کارت</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <ClozePanel notes={clozeNotes} cards={cards} onSave={onSaveCloze} onDelete={onDeleteCloze} />
    </section>
  );
}
