import { useEffect, useState } from 'react';
import { Check, RotateCcw, Shuffle, X } from 'lucide-react';
import { sfx } from '../lib/audioFx';
import type { NoteItem } from '../types';

interface FlashcardQuizModalProps {
  open: boolean;
  cards: NoteItem[];
  onClose: () => void;
  onCardMastered: (card: NoteItem) => void;
  onDeckComplete: () => void;
  readOnly?: boolean;
}

export function FlashcardQuizModal({
  open,
  cards,
  onClose,
  onCardMastered,
  onDeckComplete,
  readOnly = false,
}: FlashcardQuizModalProps) {
  const [queue, setQueue] = useState<NoteItem[]>([]);
  const [flipped, setFlipped] = useState(false);
  const [doneCount, setDoneCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);

  const shuffleDeck = (source: NoteItem[]) => {
    const copy = [...source];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    setQueue(copy);
    setFlipped(false);
    setDoneCount(0);
    setTotalCount(copy.length);
  };

  useEffect(() => {
    if (open) {
      shuffleDeck(cards);
    }
  }, [open, cards]);

  if (!open) return null;

  const current = queue[0];

  const handleGotIt = () => {
    if (!current) return;
    sfx.coin();
    if (!readOnly) onCardMastered(current);
    const nextQueue = queue.slice(1);
    setQueue(nextQueue);
    setFlipped(false);
    setDoneCount((c) => c + 1);
    if (nextQueue.length === 0 && !readOnly) {
      onDeckComplete();
    }
  };

  const handleAgain = () => {
    if (!current) return;
    sfx.flip();
    setQueue([...queue.slice(1), current]);
    setFlipped(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(5, 7, 13, 0.75)' }}
      onClick={onClose}
    >
      <div
        className="comic-panel w-full max-w-xl p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold">Shuffle Quiz</h2>
            <p className="text-xs font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {doneCount}/{totalCount} cleared
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quiz"
            className="comic-btn comic-btn-secondary w-9 h-9 p-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!current ? (
          <div className="py-8 text-center space-y-4">
            <h3 className="font-display text-2xl font-bold" style={{ color: 'var(--accent-success)' }}>
              {totalCount === 0 ? 'No Flashcards Yet' : 'Deck Cleared'}
            </h3>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              {totalCount === 0
                ? readOnly
                  ? 'No flashcards have been added to this shared vault yet.'
                  : 'Open any note and enable Flashcard Mode to add a question and answer.'
                : 'Nice work! You reviewed every card in this shuffle.'}
            </p>
            <div className="flex items-center justify-center gap-3">
              {totalCount > 0 && (
                <button
                  type="button"
                  onClick={() => shuffleDeck(cards)}
                  className="comic-btn comic-btn-primary px-4 py-2 text-sm"
                >
                  <Shuffle className="w-4 h-4" />
                  Shuffle Again
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="comic-btn comic-btn-secondary px-4 py-2 text-sm"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => {
                sfx.flip();
                setFlipped((f) => !f);
              }}
              className="w-full min-h-[210px] p-6 text-left rounded-xl border-2 flex flex-col justify-between gap-4 cursor-pointer transition-transform active:scale-[0.99]"
              style={{
                borderColor: 'var(--ink)',
                boxShadow: '4px 4px 0 0 var(--shadow-color)',
                backgroundColor: flipped ? 'var(--bg-surface)' : 'var(--bg-recessed)',
              }}
            >
              <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                <span>{current.subject || 'General Note'} · {flipped ? 'Answer' : 'Question'}</span>
                {!readOnly && <span className="font-mono tabular-nums">Mastery {current.mastery}/3</span>}
              </div>
              <p className="text-lg font-semibold leading-relaxed">
                {flipped
                  ? current.answer || current.content.slice(0, 260)
                  : current.question || current.title}
              </p>
              <span className="text-xs font-medium" style={{ color: 'var(--accent-primary)' }}>
                {flipped ? 'Click to flip back' : 'Click card to reveal answer'}
              </span>
            </button>

            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleAgain}
                className="comic-btn comic-btn-secondary flex-1 py-2.5 text-sm"
              >
                <RotateCcw className="w-4 h-4" />
                Review Again
              </button>
              <button
                type="button"
                onClick={handleGotIt}
                className="comic-btn comic-btn-primary flex-1 py-2.5 text-sm"
              >
                <Check className="w-4 h-4" />
                {readOnly ? 'Got It' : 'Got It (+10 XP)'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
