export interface ClozeText {
  segments: readonly string[];
  answers: readonly string[];
}

export interface ClozeNote {
  id: string;
  deckId: string;
  text: string;
  cardIds: readonly string[];
}

export class ClozeTextError extends Error {}

export function parseCloze(text: string): ClozeText {
  const segments: string[] = [];
  const answers: string[] = [];
  const malformed = 'نشانه‌های جای خالی را به صورت [[عبارت]] بنویسید.';
  let openAt: number | undefined;
  let previousEnd = 0;

  if (text.includes('[[[') || text.includes(']]]')) {
    throw new ClozeTextError(malformed);
  }

  for (const { 0: marker, index } of text.matchAll(/\[\[|\]\]/g)) {
    if (marker === '[[') {
      if (openAt !== undefined) {
        throw new ClozeTextError(malformed);
      }
      openAt = index;
      continue;
    }

    if (openAt === undefined) {
      throw new ClozeTextError(malformed);
    }
    const answer = text.slice(openAt + 2, index).trim();
    if (!answer) {
      throw new ClozeTextError('داخل هر جای خالی یک عبارت بنویسید.');
    }
    segments.push(text.slice(previousEnd, openAt));
    answers.push(answer);
    previousEnd = index + 2;
    openAt = undefined;
  }

  if (openAt !== undefined) {
    throw new ClozeTextError(malformed);
  }
  if (answers.length === 0) {
    throw new ClozeTextError('دست‌کم یک جای خالی با نشانهٔ [[عبارت]] وارد کنید.');
  }
  segments.push(text.slice(previousEnd));
  return { segments, answers };
}

export function clozeQuestion(text: ClozeText, hiddenIndex: number): string {
  return text.segments.map((segment, index) => {
    const answer = index === hiddenIndex ? '[…]' : text.answers[index] ?? '';
    return segment + answer;
  }).join('');
}

function edgeContext(segment: string, side: 'start' | 'end'): string {
  const normalized = segment.trim().replace(/\s+/g, ' ');
  return side === 'start' ? normalized.slice(0, 32) : normalized.slice(-32);
}

function sharedStart(left: string, right: string): number {
  let length = 0;
  while (length < left.length && length < right.length && left[length] === right[length]) {
    length += 1;
  }
  return length;
}

function gapContexts(text: ClozeText) {
  return text.answers.map((answer, index) => ({
    answer,
    before: Array.from(edgeContext(text.segments[index], 'end')).reverse().join(''),
    after: edgeContext(text.segments[index + 1], 'start'),
  }));
}

export function matchClozeGaps(before: ClozeText, after: ClozeText): Array<number | undefined> {
  const matches = Array<number | undefined>(after.answers.length).fill(undefined);
  const used = new Set<number>();
  const previous = gapContexts(before);
  const next = gapContexts(after);
  const candidates: { next: number; previous: number; anchors: number; overlap: number }[] = [];

  for (const [nextIndex, gap] of next.entries()) {
    for (const [previousIndex, oldGap] of previous.entries()) {
      if (gap.answer !== oldGap.answer) continue;
      const left = sharedStart(gap.before, oldGap.before);
      const right = sharedStart(gap.after, oldGap.after);
      const leftAnchor = left > 0 && left === Math.min(gap.before.length, oldGap.before.length);
      const rightAnchor = right > 0 && right === Math.min(gap.after.length, oldGap.after.length);
      candidates.push({
        next: nextIndex,
        previous: previousIndex,
        anchors: Number(leftAnchor) + Number(rightAnchor),
        overlap: left + right,
      });
    }
  }

  // Prefer surviving context across insertions and removals, then original occurrence order.
  candidates.sort((a, b) => b.anchors - a.anchors || b.overlap - a.overlap
    || a.next - b.next || a.previous - b.previous);
  for (const candidate of candidates) {
    if (matches[candidate.next] === undefined && !used.has(candidate.previous)) {
      matches[candidate.next] = candidate.previous;
      used.add(candidate.previous);
    }
  }
  return matches;
}
