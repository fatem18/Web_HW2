import { useEffect, useRef, useState } from 'react';
import { CARD_SECONDS, remainingCardSeconds, startCardClock, studyTotals, WARNING_SECONDS } from '../domain/study';
import type { StudyState, TimedAction, TimedCardClock } from '../domain/study';
import type { Flashcard } from '../domain/types';

const numbers = new Intl.NumberFormat('fa-IR');
const percent = new Intl.NumberFormat('fa-IR', { style: 'percent', maximumFractionDigits: 0 });

interface StudyPanelProps {
  study: StudyState;
  deckName: string;
  card?: Flashcard;
  error: string | null;
  onReveal: () => void;
  onAnswer: (cardId: string, isCorrect: boolean) => void;
  visible: boolean;
  onStartClock: (clock: TimedCardClock) => boolean;
  onTimedAction: (clock: TimedCardClock, action: TimedAction, now: number) => void;
  onExit: () => void;
}

function formatDuration(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000);
  return `${numbers.format(Math.floor(seconds / 60))} دقیقه و ${numbers.format(seconds % 60)} ثانیه`;
}

export function StudyPanel({ study, deckName, card, error, onReveal, onAnswer, visible, onStartClock, onTimedAction, onExit }: StudyPanelProps) {
  const [clockReady, setClockReady] = useState(false);
  const startedHere = useRef(false);
  const expiredToken = useRef<string | null>(null);
  const [remaining, setRemaining] = useState({ token: '', seconds: CARD_SECONDS });
  const timed = study.status === 'active' && study.mode === 'timed';
  const clock = timed && clockReady ? study.clock : undefined;
  const seconds = clock?.token === remaining.token ? remaining.seconds : CARD_SECONDS;

  useEffect(() => {
    if (!timed || !card || !visible || startedHere.current) return;
    const start = () => {
      if (startedHere.current || document.visibilityState !== 'visible') return;
      startedHere.current = true;
      const registered = onStartClock(startCardClock(study, card.id, Date.now(), crypto.randomUUID()));
      setClockReady(registered);
    };
    start();
    document.addEventListener('visibilitychange', start);
    return () => document.removeEventListener('visibilitychange', start);
  }, [card, onStartClock, study, timed, visible]);

  useEffect(() => {
    if (!clock) return;
    const updateTime = () => {
      const now = Date.now();
      const remaining = remainingCardSeconds(clock, now);
      setRemaining((previous) => previous.token === clock.token && previous.seconds === remaining
        ? previous : { token: clock.token, seconds: remaining });
      if (remaining === 0 && expiredToken.current !== clock.token) {
        expiredToken.current = clock.token;
        onTimedAction(clock, 'expire', now);
      }
    };
    updateTime();
    const interval = window.setInterval(updateTime, 200);
    const expiry = window.setTimeout(updateTime, Math.max(0, clock.expiresAt - Date.now()));
    document.addEventListener('visibilitychange', updateTime);
    window.addEventListener('focus', updateTime);
    return () => {
      window.clearInterval(interval);
      window.clearTimeout(expiry);
      document.removeEventListener('visibilitychange', updateTime);
      window.removeEventListener('focus', updateTime);
    };
  }, [clock, onTimedAction]);

  function reveal() {
    if (clock) onTimedAction(clock, 'reveal', Date.now());
    else onReveal();
  }

  function answer(cardId: string, isCorrect: boolean) {
    if (clock) onTimedAction(clock, isCorrect ? 'correct' : 'incorrect', Date.now());
    else onAnswer(cardId, isCorrect);
  }

  function exit() {
    if (clock) onTimedAction(clock, 'finish', Date.now());
    else onExit();
  }

  const title = study.status === 'complete' ? 'نتیجهٔ جلسه'
    : study.mode === 'timed' ? 'جلسهٔ مطالعهٔ زمان‌دار' : 'جلسهٔ مطالعه';
  const totals = study.status === 'active' ? studyTotals(study.answers) : study;
  const reviewedCount = totals.correct + totals.incorrect;

  return (
    <main className="study-layout">
      <h1>{title}</h1>
      {error && <p className="notice form-error" role="alert">{error}</p>}
      <section className="panel" aria-labelledby="study-deck">
        <h2 id="study-deck" dir="auto">{deckName}</h2>

        {study.status === 'active' && (
          <>
            <div className="study-card-header">
              <p className="study-progress">
                کارت {numbers.format(reviewedCount + 1)} از {numbers.format(study.cardIds.length)}
              </p>
              {clock && <div className={seconds <= WARNING_SECONDS ? 'study-timer timer-warning' : 'study-timer'}>
                <span role="timer" aria-label="زمان باقی‌مانده">{numbers.format(seconds)} ثانیه مانده</span>
                {seconds <= WARNING_SECONDS && <span role="status">زمان رو به پایان است</span>}
              </div>}
            </div>
            {card ? (
              <div className="flashcard study-card" aria-live="polite">
                <p className="question" dir="auto">{card.question}</p>
                {study.answerVisible && <p className="answer study-answer" dir="auto">{card.answer}</p>}
                <div className="actions">
                  {study.answerVisible ? (
                    <>
                      <button type="button" className="primary" disabled={timed && !clock} onClick={() => answer(card.id, true)}>بلد بودم</button>
                      <button type="button" disabled={timed && !clock} onClick={() => answer(card.id, false)}>بلد نبودم</button>
                    </>
                  ) : <button type="button" className="primary" disabled={timed && !clock} onClick={reveal}>نمایش پاسخ</button>}
                </div>
              </div>
            ) : <p className="notice form-error" role="alert">کارت فعلی پیدا نشد.</p>}
          </>
        )}

        <dl className="study-stats" aria-label="آمار مرور">
          <div><dt>درست</dt><dd>{numbers.format(totals.correct)}</dd></div>
          <div><dt>غلط</dt><dd>{numbers.format(totals.incorrect)}</dd></div>
          {study.status === 'complete' && (
            <>
              <div><dt>موفقیت</dt><dd>{percent.format(reviewedCount === 0 ? 0 : totals.correct / reviewedCount)}</dd></div>
              <div><dt>جعبهٔ تغییریافته</dt><dd>{numbers.format(study.boxesChanged)}</dd></div>
              {study.mode === 'timed' && <div><dt>اتمام زمان</dt><dd>{numbers.format(study.timedOut)}</dd></div>}
              <div><dt>مدت جلسه</dt><dd>{formatDuration(study.durationMs)}</dd></div>
            </>
          )}
        </dl>

        <button type="button" className={study.status === 'complete' ? 'primary' : undefined} onClick={exit}>
          {study.status === 'active' ? 'پایان جلسه' : 'بازگشت به مجموعه‌ها'}
        </button>
      </section>
    </main>
  );
}
