import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Download,
  FileJson,
  FileUp,
  HelpCircle,
  Trash2,
} from 'lucide-react';
import { McqConverterPanel } from '../components/McqConverterPanel';
import { McqPracticeDeck, type McqActiveMode } from '../components/McqPracticeDeck';
import { VoiceInput } from '../components/VoiceField';
import { triggerJsonDownload, triggerTemplateDownload } from '../lib/mcqExtractor';
import type { McqDeckMeta, McqQuestion } from '../types';

interface McqStudioViewProps {
  decks: McqDeckMeta[];
  onLoadDeckQuestions: (deckId: string) => Promise<McqQuestion[]>;
  onSaveDeck: (input: {
    id?: string;
    title: string;
    subject: string;
    sourceName: string;
    questions: McqQuestion[];
    lastPracticeScore?: number;
    lastPracticeTotal?: number;
  }) => Promise<McqDeckMeta>;
  onSavePracticeScore: (deckId: string, score: number, total: number) => Promise<void>;
  onDeleteDeck: (deckId: string) => Promise<void>;
  onToast: (msg: string) => void;
  jumpTarget?: { deckId: string; questionIdx?: number; nonce: number } | null;
  readOnly?: boolean;
}

export function McqStudioView({
  decks,
  onLoadDeckQuestions,
  onSaveDeck,
  onSavePracticeScore,
  onDeleteDeck,
  onToast,
  jumpTarget,
  readOnly = false,
}: McqStudioViewProps) {
  const [stage, setStage] = useState<'library' | 'convert' | 'deck'>('library');
  const [convertMode, setConvertMode] = useState<'file' | 'json'>('file');
  const [activeDeck, setActiveDeck] = useState<McqDeckMeta | null>(null);
  const [activeQuestions, setActiveQuestions] = useState<McqQuestion[]>([]);
  const [activeMode, setActiveMode] = useState<McqActiveMode>('practice');
  const [activeQuestionIdx, setActiveQuestionIdx] = useState<number>(0);
  const [loadingDeckId, setLoadingDeckId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [subjectFilter, setSubjectFilter] = useState<string>('All');
  const [search, setSearch] = useState('');

  const subjects = useMemo(() => {
    const uniq = new Set<string>();
    decks.forEach((d) => {
      if (d.subject.trim()) uniq.add(d.subject.trim());
    });
    return ['All', ...Array.from(uniq).sort()];
  }, [decks]);

  const filteredDecks = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return decks.filter((d) => {
      if (subjectFilter !== 'All' && d.subject.trim() !== subjectFilter) return false;
      if (!needle) return true;
      return (
        d.title.toLowerCase().includes(needle) ||
        d.subject.toLowerCase().includes(needle) ||
        d.sourceName.toLowerCase().includes(needle)
      );
    });
  }, [decks, subjectFilter, search]);

  const totalMcqs = useMemo(
    () => decks.reduce((acc, d) => acc + d.totalCount, 0),
    [decks]
  );

  const handleOpenDeck = async (deck: McqDeckMeta, mode: McqActiveMode, startIdx = 0) => {
    setLoadingDeckId(deck.id);
    try {
      const qs = await onLoadDeckQuestions(deck.id);
      if (qs.length === 0) {
        onToast('This deck has no saved questions.');
        return;
      }
      setActiveDeck(deck);
      setActiveQuestions(qs);
      setActiveMode(mode);
      setActiveQuestionIdx(Math.max(0, Math.min(qs.length - 1, startIdx)));
      setStage('deck');
    } finally {
      setLoadingDeckId(null);
    }
  };

  useEffect(() => {
    if (!jumpTarget) return;
    const targetDeck = decks.find((d) => d.id === jumpTarget.deckId);
    if (!targetDeck) return;
    void handleOpenDeck(targetDeck, 'practice', jumpTarget.questionIdx ?? 0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpTarget?.nonce]);

  const handleDownloadDeck = async (deck: McqDeckMeta) => {
    setLoadingDeckId(deck.id);
    try {
      const qs = await onLoadDeckQuestions(deck.id);
      triggerJsonDownload({ title: deck.title, subject: deck.subject, questions: qs });
      onToast(`Downloaded ${deck.title}.json`);
    } finally {
      setLoadingDeckId(null);
    }
  };

  if (!readOnly && stage === 'convert') {
    return (
      <McqConverterPanel
        initialMode={convertMode}
        onCancel={() => setStage('library')}
        onToast={onToast}
        onSaveDeck={async (payload) => {
          const saved = await onSaveDeck(payload);
          setActiveDeck(saved);
          setActiveQuestions(payload.questions);
          setActiveMode('practice');
          setStage('deck');
        }}
      />
    );
  }

  if (stage === 'deck' && activeDeck) {
    return (
      <McqPracticeDeck
        deck={activeDeck}
        initialQuestions={activeQuestions}
        initialMode={activeMode}
        initialQuestionIdx={activeQuestionIdx}
        readOnly={readOnly}
        onBack={() => setStage('library')}
        onToast={onToast}
        onSaveQuestions={async (updated) => {
          const saved = await onSaveDeck({
            id: activeDeck.id,
            title: updated.title,
            subject: updated.subject,
            sourceName: activeDeck.sourceName,
            questions: updated.questions,
            lastPracticeScore: activeDeck.lastPracticeScore,
            lastPracticeTotal: activeDeck.lastPracticeTotal,
          });
          setActiveDeck(saved);
          setActiveQuestions(updated.questions);
        }}
        onSavePracticeScore={async (score, total) => {
          await onSavePracticeScore(activeDeck.id, score, total);
          setActiveDeck((prev) =>
            prev ? { ...prev, lastPracticeScore: score, lastPracticeTotal: total } : prev
          );
          onToast(`Round finished: ${score}/${total} correct!`);
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-2xl sm:text-3xl font-bold leading-tight">
            MCQ Studio
          </h2>
          <p className="text-xs sm:text-sm" style={{ color: 'var(--text-muted)' }}>
            {readOnly
              ? `${decks.length} deck${decks.length === 1 ? '' : 's'} · ${totalMcqs} questions available — open Practice or Read mode.`
              : `${decks.length} deck${decks.length === 1 ? '' : 's'} · ${totalMcqs} questions saved — convert PDF/Word banks into JSON for Read & Practice drills.`}
          </p>
        </div>

        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                triggerTemplateDownload();
                onToast('Downloaded mcq-template.json');
              }}
              className="comic-btn comic-btn-secondary px-3.5 py-2 text-xs sm:text-sm"
            >
              <Download className="w-4 h-4" />
              JSON Template
            </button>
            <button
              type="button"
              onClick={() => { setConvertMode('json'); setStage('convert'); }}
              className="comic-btn comic-btn-secondary px-3.5 py-2 text-xs sm:text-sm"
            >
              <FileJson className="w-4 h-4" />
              Import JSON
            </button>
            <button
              type="button"
              onClick={() => { setConvertMode('file'); setStage('convert'); }}
              className="comic-btn comic-btn-primary px-4 py-2 text-xs sm:text-sm"
            >
              <FileUp className="w-4 h-4" />
              Convert PDF / Word
            </button>
          </div>
        )}
      </div>

      {/* Filters & Search */}
      {decks.length > 0 && (
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {subjects.map((sub) => (
              <button
                key={sub}
                type="button"
                onClick={() => setSubjectFilter(sub)}
                className={`comic-btn px-3 py-1.5 text-xs ${subjectFilter === sub ? 'comic-btn-primary' : 'comic-btn-secondary'}`}
              >
                {sub}
              </button>
            ))}
          </div>
          <VoiceInput
            value={search}
            onChange={setSearch}
            placeholder="Search decks..."
            className="md:w-72"
          />
        </div>
      )}

      {/* Deck Library Grid */}
      {decks.length === 0 ? (
        <section className="comic-panel p-8 sm:p-10 text-center space-y-4">
          <FileJson className="w-10 h-10 mx-auto" style={{ color: 'var(--accent-primary)' }} />
          <div className="space-y-1.5 max-w-md mx-auto">
            <h3 className="font-display text-2xl font-bold">{readOnly ? 'No MCQ Decks Shared Yet' : 'No MCQ Decks Yet'}</h3>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {readOnly
                ? 'The vault owner has not uploaded any MCQ decks yet.'
                : 'Upload a 100, 200, or 300+ MCQ PDF or Word (.docx) document. We’ll convert it to clean downloadable JSON and open it for blind Practice or quick Read revision.'}
            </p>
          </div>
          {!readOnly && (
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => { setConvertMode('file'); setStage('convert'); }}
                className="comic-btn comic-btn-primary px-5 py-2.5 text-sm"
              >
                <FileUp className="w-4 h-4" />
                Convert PDF / Word
              </button>
              <button
                type="button"
                onClick={() => { setConvertMode('json'); setStage('convert'); }}
                className="comic-btn comic-btn-secondary px-4 py-2.5 text-sm"
              >
                <FileJson className="w-4 h-4" />
                Import JSON
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerTemplateDownload();
                  onToast('Downloaded mcq-template.json');
                }}
                className="comic-btn comic-btn-secondary px-4 py-2.5 text-sm"
              >
                <Download className="w-4 h-4" />
                JSON Template
              </button>
            </div>
          )}
        </section>
      ) : filteredDecks.length === 0 ? (
        <div className="comic-panel p-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
          No MCQ decks match your filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredDecks.map((deck) => {
            const busy = loadingDeckId === deck.id;
            const confirmingDelete = confirmDeleteId === deck.id;
            const missingKey = Math.max(0, deck.totalCount - deck.answeredCount);

            return (
              <article key={deck.id} className="comic-panel p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                    <span className="truncate">
                      {deck.subject || 'General'} · <span className="font-mono tabular-nums">{deck.totalCount} MCQs</span>
                    </span>
                    {!readOnly && (
                      confirmingDelete ? (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void onDeleteDeck(deck.id);
                          }}
                          className="text-xs font-bold shrink-0 cursor-pointer hover:underline"
                          style={{ color: 'var(--accent-danger)' }}
                        >
                          Confirm
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(deck.id)}
                          aria-label={`Delete ${deck.title}`}
                          className="p-0.5 hover:opacity-75 cursor-pointer shrink-0"
                          style={{ color: 'var(--accent-danger)' }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )
                    )}
                  </div>

                  <h3 className="font-display text-xl font-bold leading-snug line-clamp-2">
                    {deck.title}
                  </h3>

                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    <span>{deck.answeredCount}/{deck.totalCount} keyed</span>
                    {!readOnly && deck.lastPracticeScore >= 0 && deck.lastPracticeTotal > 0 && (
                      <>
                        <span>·</span>
                        <span style={{ color: 'var(--accent-success)' }}>
                          Last: {deck.lastPracticeScore}/{deck.lastPracticeTotal}
                        </span>
                      </>
                    )}
                    {missingKey > 0 && (
                      <>
                        <span>·</span>
                        <span style={{ color: 'var(--accent-warn)' }}>{missingKey} unkeyed</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleOpenDeck(deck, 'practice')}
                    className="comic-btn comic-btn-primary px-3.5 py-2 text-xs flex-1"
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                    {busy ? 'Loading...' : 'Practice'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleOpenDeck(deck, 'read')}
                    className="comic-btn comic-btn-secondary px-3 py-2 text-xs"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    Read
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDownloadDeck(deck)}
                    title="Download JSON"
                    aria-label={`Download ${deck.title} JSON`}
                    className="comic-btn comic-btn-secondary w-9 h-8 p-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
