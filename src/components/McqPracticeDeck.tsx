import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileJson,
  HelpCircle,
  Lock,
  Play,
  RotateCcw,
  Save,
  Sparkles,
  Square,
  Upload,
  XCircle,
} from 'lucide-react';
import { sfx } from '../lib/audioFx';
import { generateMcqExplanation, parseAndValidateMcqJson, triggerJsonDownload } from '../lib/mcqExtractor';
import { VoiceInput } from './VoiceField';
import type { McqDeckJson, McqDeckMeta, McqQuestion } from '../types';

export type McqActiveMode = 'practice' | 'read' | 'json';

interface McqPracticeDeckProps {
  deck: McqDeckMeta;
  initialQuestions: McqQuestion[];
  initialMode?: McqActiveMode;
  initialQuestionIdx?: number;
  onBack: () => void;
  onSaveQuestions: (updated: {
    title: string;
    subject: string;
    questions: McqQuestion[];
  }) => Promise<void>;
  onSavePracticeScore: (score: number, total: number) => Promise<void>;
  onToast: (msg: string) => void;
  readOnly?: boolean;
}

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];
const READ_PAGE_SIZE = 50;

export function McqPracticeDeck({
  deck,
  initialQuestions,
  initialMode = 'practice',
  initialQuestionIdx = 0,
  onBack,
  onSaveQuestions,
  onSavePracticeScore,
  onToast,
  readOnly = false,
}: McqPracticeDeckProps) {
  const [mode, setMode] = useState<McqActiveMode>(() =>
    readOnly && initialMode === 'json' ? 'read' : initialMode
  );
  const [questions, setQuestions] = useState<McqQuestion[]>(initialQuestions);
  const [deckTitle, setDeckTitle] = useState(deck.title);
  const [deckSubject, setDeckSubject] = useState(deck.subject);

  // Practice mode state:
  // - wrongAttempts[i] collects every wrong option clicked (turns red, allows retry)
  // - solved[i] becomes true once the right option is clicked (locks/fixes the answer)
  const [currentIdx, setCurrentIdx] = useState(() =>
    Math.max(0, Math.min(initialQuestions.length - 1, initialQuestionIdx))
  );
  const [wrongAttempts, setWrongAttempts] = useState<Record<number, number[]>>({});
  const [solved, setSolved] = useState<Record<number, boolean>>({});
  const scoreSavedRef = useRef(false);

  // AI Explanation generator state
  const [explainingIdx, setExplainingIdx] = useState<number | null>(null);
  const [explainError, setExplainError] = useState<string | null>(null);

  // Read mode state
  const [readQuery, setReadQuery] = useState('');
  const [readPage, setReadPage] = useState(() => Math.floor(Math.max(0, initialQuestionIdx) / READ_PAGE_SIZE));
  const [speakingId, setSpeakingId] = useState<number | null>(null);

  // JSON mode state
  const [jsonText, setJsonText] = useState(() =>
    JSON.stringify({ title: deck.title, subject: deck.subject, questions: initialQuestions }, null, 2)
  );
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [savingJson, setSavingJson] = useState(false);
  const replaceFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setQuestions(initialQuestions);
    setDeckTitle(deck.title);
    setDeckSubject(deck.subject);
    setJsonText(JSON.stringify({ title: deck.title, subject: deck.subject, questions: initialQuestions }, null, 2));
  }, [deck.id, deck.title, deck.subject, initialQuestions]);

  useEffect(() => {
    setMode(readOnly && initialMode === 'json' ? 'read' : initialMode);
    const clamped = Math.max(0, Math.min(Math.max(0, initialQuestions.length - 1), initialQuestionIdx));
    setCurrentIdx(clamped);
    setReadPage(Math.floor(clamped / READ_PAGE_SIZE));
    setExplainError(null);
  }, [deck.id, initialMode, initialQuestionIdx, initialQuestions.length, readOnly]);

  // Stop speech when leaving or switching tabs
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const currentQuestion = questions[currentIdx];

  const stats = useMemo(() => {
    let firstTryCorrect = 0;
    let totalWrongClicks = 0;
    let solvedCount = 0;
    for (let i = 0; i < questions.length; i++) {
      const wrongs = wrongAttempts[i] ?? [];
      totalWrongClicks += wrongs.length;
      if (solved[i]) {
        solvedCount += 1;
        if (questions[i].answerIndex !== null && wrongs.length === 0) {
          firstTryCorrect += 1;
        }
      }
    }
    return {
      firstTryCorrect,
      solvedCount,
      totalWrongClicks,
      remaining: Math.max(0, questions.length - solvedCount),
    };
  }, [wrongAttempts, solved, questions]);

  // Save final practice score once every question has been solved
  useEffect(() => {
    if (readOnly) return;
    if (questions.length > 0 && stats.solvedCount === questions.length && !scoreSavedRef.current) {
      scoreSavedRef.current = true;
      const gradable = questions.filter((q) => q.answerIndex !== null).length;
      if (gradable > 0) {
        void onSavePracticeScore(stats.firstTryCorrect, gradable);
      }
    }
  }, [stats.solvedCount, stats.firstTryCorrect, questions, onSavePracticeScore, readOnly]);

  const handleSelectOption = (optionIdx: number) => {
    if (!currentQuestion || solved[currentIdx]) return;

    // If question has no key, accept any tap and mark fixed/reviewed
    if (currentQuestion.answerIndex === null) {
      setSolved((prev) => ({ ...prev, [currentIdx]: true }));
      sfx.flip();
      return;
    }

    if (optionIdx === currentQuestion.answerIndex) {
      // Correct! Lock / fix the question permanently for this round
      setSolved((prev) => ({ ...prev, [currentIdx]: true }));
      sfx.coin();
    } else {
      // Wrong! Turn this option red and let the user retry until they get the right one
      setWrongAttempts((prev) => {
        const existing = prev[currentIdx] ?? [];
        if (existing.includes(optionIdx)) return prev;
        return { ...prev, [currentIdx]: [...existing, optionIdx] };
      });
      sfx.zap();
    }
  };

  // Keyboard shortcuts in Practice mode: A-D / 1-4 to pick, ArrowLeft / ArrowRight to move
  useEffect(() => {
    if (mode !== 'practice') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowRight' || (e.key === 'Enter' && solved[currentIdx])) {
        if (currentIdx < questions.length - 1) setCurrentIdx((i) => i + 1);
      } else if (e.key === 'ArrowLeft') {
        if (currentIdx > 0) setCurrentIdx((i) => i - 1);
      } else if (currentQuestion && !solved[currentIdx]) {
        const lower = e.key.toLowerCase();
        const keyMap: Record<string, number> = { a: 0, b: 1, c: 2, d: 3, '1': 0, '2': 1, '3': 2, '4': 3 };
        if (lower in keyMap && keyMap[lower] < currentQuestion.options.length) {
          handleSelectOption(keyMap[lower]);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleResetPractice = () => {
    setWrongAttempts({});
    setSolved({});
    setCurrentIdx(0);
    scoreSavedRef.current = false;
    onToast('Practice session reset.');
  };

  const handleReadAloud = (q: McqQuestion) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speakingId === q.id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const ansText =
      q.answerIndex !== null && q.options[q.answerIndex]
        ? `Correct answer: ${LETTERS[q.answerIndex] ?? ''}, ${q.options[q.answerIndex]}.`
        : '';
    const utterance = new SpeechSynthesisUtterance(
      `Question ${q.id}. ${q.question}. ${q.options.map((o, i) => `Option ${LETTERS[i] ?? i + 1}: ${o}`).join('. ')}. ${ansText}`
    );
    utterance.onend = () => setSpeakingId(null);
    utterance.onerror = () => setSpeakingId(null);
    setSpeakingId(q.id);
    window.speechSynthesis.speak(utterance);
  };

  const handleGenerateExplanation = async (qIdx: number, wrongIdx?: number | null) => {
    if (readOnly) return;
    const target = questions[qIdx];
    if (!target || target.answerIndex === null) return;
    setExplainingIdx(qIdx);
    setExplainError(null);
    try {
      const explanation = await generateMcqExplanation({
        question: target.question,
        options: target.options,
        answerIndex: target.answerIndex,
        wrongIndex: wrongIdx ?? null,
      });
      const updated = questions.map((item, idx) =>
        idx === qIdx ? { ...item, explanation } : item
      );
      setQuestions(updated);
      setJsonText(JSON.stringify({ title: deckTitle, subject: deckSubject, questions: updated }, null, 2));
      await onSaveQuestions({ title: deckTitle, subject: deckSubject, questions: updated });
      onToast(`Saved 2-line explanation for Q${target.id}!`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not generate explanation.';
      setExplainError(msg);
      onToast(msg);
    } finally {
      setExplainingIdx(null);
    }
  };

  const handleSaveJsonEdits = async () => {
    if (readOnly) return;
    const validated = parseAndValidateMcqJson(jsonText, deckTitle, deckSubject);
    if (!validated.ok) {
      setJsonError(validated.error);
      return;
    }
    setJsonError(null);
    setSavingJson(true);
    try {
      setQuestions(validated.deck.questions);
      setDeckTitle(validated.deck.title);
      setDeckSubject(validated.deck.subject);
      setCurrentIdx(0);
      setWrongAttempts({});
      setSolved({});
      scoreSavedRef.current = false;
      await onSaveQuestions(validated.deck);
      onToast(`Saved ${validated.deck.questions.length} MCQs!`);
    } finally {
      setSavingJson(false);
    }
  };

  const handleReplaceJsonFile = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const validated = parseAndValidateMcqJson(text, deckTitle, deckSubject);
    if (!validated.ok) {
      setJsonError(validated.error);
      return;
    }
    setJsonError(null);
    setJsonText(JSON.stringify(validated.deck, null, 2));
    onToast('Loaded JSON — click Save Changes to apply.');
  };

  const filteredRead = useMemo(() => {
    const needle = readQuery.trim().toLowerCase();
    const mapped = questions.map((q, idx) => ({ q, idx }));
    if (!needle) return mapped;
    return mapped.filter(
      ({ q }) =>
        q.question.toLowerCase().includes(needle) ||
        String(q.id).includes(needle) ||
        q.options.some((o) => o.toLowerCase().includes(needle))
    );
  }, [questions, readQuery]);

  const totalReadPages = Math.max(1, Math.ceil(filteredRead.length / READ_PAGE_SIZE));
  const safeReadPage = Math.min(readPage, totalReadPages - 1);
  const readSlice = filteredRead.slice(
    safeReadPage * READ_PAGE_SIZE,
    safeReadPage * READ_PAGE_SIZE + READ_PAGE_SIZE
  );

  const exportPayload: McqDeckJson = {
    title: deckTitle,
    subject: deckSubject,
    questions,
  };

  const currentWrongs = wrongAttempts[currentIdx] ?? [];
  const isSolved = Boolean(solved[currentIdx]);

  return (
    <div className="space-y-5">
      {/* Top Deck Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button type="button" onClick={onBack} className="comic-btn comic-btn-secondary px-3 py-2 text-xs shrink-0">
            <ArrowLeft className="w-3.5 h-3.5" />
            Decks
          </button>
          <div className="min-w-0">
            <h2 className="font-display text-2xl font-bold truncate leading-tight">{deckTitle}</h2>
            <p className="text-xs font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {deckSubject ? `${deckSubject} · ` : ''}{questions.length} MCQs
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMode('read')}
              className={`comic-btn px-3.5 py-1.5 text-xs ${mode === 'read' ? 'comic-btn-primary' : 'comic-btn-secondary'}`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              Read
            </button>
            <button
              type="button"
              onClick={() => setMode('practice')}
              className={`comic-btn px-3.5 py-1.5 text-xs ${mode === 'practice' ? 'comic-btn-primary' : 'comic-btn-secondary'}`}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              Practice
            </button>
          </div>
          {!readOnly && (
            <>
              <span className="hidden sm:inline h-5 w-px mx-0.5" style={{ backgroundColor: 'var(--border-color)' }} />
              <button
                type="button"
                onClick={() => {
                  setJsonText(JSON.stringify(exportPayload, null, 2));
                  setJsonError(null);
                  setMode('json');
                }}
                className={`comic-btn px-3 py-1.5 text-xs ${mode === 'json' ? 'comic-btn-primary' : 'comic-btn-secondary'}`}
              >
                <FileJson className="w-3.5 h-3.5" />
                JSON
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => triggerJsonDownload(exportPayload)}
            title="Download JSON file"
            aria-label="Download JSON file"
            className="comic-btn comic-btn-secondary px-3 py-1.5 text-xs"
          >
            <Download className="w-3.5 h-3.5" />
            Download
          </button>
        </div>
      </div>

      {/* ---------- PRACTICE VIEW (Retry Until Right · Lock When Right) ---------- */}
      {mode === 'practice' && currentQuestion && (
        <div className="space-y-5 max-w-4xl mx-auto">
          {/* Score & Progress Strip */}
          <section className="comic-panel-sm px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm font-mono tabular-nums">
              <span className="font-bold" style={{ color: 'var(--accent-primary)' }}>
                Q {currentIdx + 1} / {questions.length}
              </span>
              <span style={{ color: 'var(--text-muted)' }}>·</span>
              <span style={{ color: 'var(--accent-success)' }}>{stats.solvedCount} Solved</span>
              <span style={{ color: 'var(--text-muted)' }}>·</span>
              <span style={{ color: 'var(--text-main)' }}>{stats.firstTryCorrect} 1st-try</span>
              <span style={{ color: 'var(--text-muted)' }}>·</span>
              <span style={{ color: 'var(--accent-danger)' }}>{stats.totalWrongClicks} Wrong tries</span>
              <span style={{ color: 'var(--text-muted)' }}>·</span>
              <span style={{ color: 'var(--text-muted)' }}>{stats.remaining} Left</span>
            </div>
            <button type="button" onClick={handleResetPractice} className="inline-flex items-center gap-1.5 text-xs font-semibold hover:underline cursor-pointer" style={{ color: 'var(--text-muted)' }}>
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </section>

          {/* Main Question on Top + 4 Chunky Options Underneath */}
          <section className="comic-panel p-5 sm:p-7 space-y-6">
            <div className="space-y-2">
              <p className="text-xs font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                Question #{currentQuestion.id}
              </p>
              <h3 className="text-lg sm:text-2xl font-semibold leading-relaxed text-balance">
                {currentQuestion.question}
              </h3>
            </div>

            <div className="space-y-3">
              {currentQuestion.options.map((opt, optIdx) => {
                const isWrongTried = currentWrongs.includes(optIdx);
                const isRightOption = currentQuestion.answerIndex === optIdx;
                const showRightLocked = isSolved && isRightOption;
                const showUnkeyedLocked = isSolved && currentQuestion.answerIndex === null;
                const optionDisabled = isSolved || isWrongTried;

                let borderColor = 'var(--ink)';
                let bgColor = 'var(--bg-recessed)';
                let textColor = 'var(--text-main)';
                let badgeBg = 'var(--bg-panel)';
                let badgeColor = 'var(--text-main)';
                let badgeBorder = borderColor;

                if (showRightLocked) {
                  borderColor = 'var(--accent-success)';
                  bgColor = 'color-mix(in srgb, var(--accent-success) 20%, var(--bg-panel))';
                  badgeColor = 'var(--accent-success)';
                  badgeBorder = 'var(--accent-success)';
                } else if (isWrongTried) {
                  borderColor = '#7F1D1D';
                  bgColor = '#B91C1C';
                  textColor = '#FFFFFF';
                  badgeBg = '#7F1D1D';
                  badgeColor = '#FFFFFF';
                  badgeBorder = '#FFFFFF';
                } else if (showUnkeyedLocked) {
                  borderColor = 'var(--accent-warn)';
                  bgColor = 'color-mix(in srgb, var(--accent-warn) 16%, var(--bg-panel))';
                  badgeBorder = 'var(--accent-warn)';
                }

                return (
                  <button
                    key={optIdx}
                    type="button"
                    disabled={optionDisabled}
                    onClick={() => handleSelectOption(optIdx)}
                    className={`w-full min-h-[56px] p-4 rounded-xl border-2 text-left flex items-center gap-3.5 transition-all ${
                      optionDisabled ? 'cursor-default' : 'cursor-pointer hover:-translate-y-0.5'
                    }`}
                    style={{
                      borderColor,
                      backgroundColor: bgColor,
                      color: textColor,
                      boxShadow: optionDisabled ? 'none' : '3px 3px 0 0 var(--shadow-color)',
                    }}
                  >
                    <span
                      className="w-8 h-8 rounded-lg border-2 flex items-center justify-center font-mono text-sm font-bold shrink-0"
                      style={{
                        borderColor: badgeBorder,
                        backgroundColor: badgeBg,
                        color: badgeColor,
                      }}
                    >
                      {LETTERS[optIdx] ?? optIdx + 1}
                    </span>
                    <span className="flex-1 text-sm sm:text-base font-medium leading-snug">{opt}</span>
                    {showRightLocked && (
                      <span className="inline-flex items-center gap-1 text-xs font-bold shrink-0" style={{ color: 'var(--accent-success)' }}>
                        <CheckCircle2 className="w-4 h-4" />
                        Correct · Fixed
                      </span>
                    )}
                    {isWrongTried && (
                      <span className="inline-flex items-center gap-1 text-xs font-bold shrink-0" style={{ color: '#FFFFFF' }}>
                        <XCircle className="w-4 h-4" />
                        Wrong
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Live Feedback Banner */}
            {!isSolved && currentWrongs.length > 0 && (
              <div
                className="p-3.5 rounded-xl border-2 text-sm font-semibold flex items-center gap-2.5"
                style={{ borderColor: '#7F1D1D', backgroundColor: '#B91C1C', color: '#FFFFFF' }}
              >
                <XCircle className="w-4 h-4 shrink-0" />
                <span>
                  This answer is wrong! Pick another option to retry until you get the right one.
                </span>
              </div>
            )}

            {isSolved && currentQuestion.answerIndex !== null && (
              <div
                className="p-4 rounded-xl border-2 text-sm leading-relaxed space-y-2.5"
                style={{
                  borderColor: 'var(--accent-success)',
                  backgroundColor: 'color-mix(in srgb, var(--accent-success) 14%, var(--bg-panel))',
                  color: 'var(--text-main)',
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold flex items-center gap-1.5" style={{ color: 'var(--accent-success)' }}>
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    {currentWrongs.length === 0
                      ? 'Correct on your first try! This answer is now fixed.'
                      : `Correct! Fixed after ${currentWrongs.length} wrong ${currentWrongs.length === 1 ? 'try' : 'tries'}.`}
                  </p>
                  {!readOnly && !currentQuestion.explanation && (
                    <button
                      type="button"
                      disabled={explainingIdx === currentIdx}
                      onClick={() =>
                        void handleGenerateExplanation(
                          currentIdx,
                          currentWrongs.length > 0 ? currentWrongs[currentWrongs.length - 1] : null
                        )
                      }
                      className="comic-btn comic-btn-primary px-3 py-1.5 text-xs shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {explainingIdx === currentIdx
                        ? 'Explaining...'
                        : currentWrongs.length > 0
                          ? 'Explain why (2 lines)'
                          : 'Generate explanation'}
                    </button>
                  )}
                </div>

                {currentQuestion.explanation && (
                  <p className="text-sm pt-0.5" style={{ color: 'var(--text-main)' }}>
                    <span className="font-semibold">Explanation: </span>
                    {currentQuestion.explanation}
                  </p>
                )}

                {explainError && !currentQuestion.explanation && (
                  <p className="text-xs font-semibold" style={{ color: 'var(--accent-danger)' }}>
                    {explainError}
                  </p>
                )}
              </div>
            )}

            {isSolved && currentQuestion.answerIndex === null && (
              <p className="text-xs font-semibold" style={{ color: 'var(--accent-warn)' }}>
                {readOnly
                  ? 'No answer key was set for this question.'
                  : 'This question has no answer key set yet. You can add its answer in the JSON tab.'}
              </p>
            )}
          </section>

          {/* Prev / Next Controls */}
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={currentIdx === 0}
              onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              className="comic-btn comic-btn-secondary px-4 py-2.5 text-sm"
            >
              <ChevronLeft className="w-4 h-4" />
              Previous
            </button>
            <span className="text-xs hidden sm:inline" style={{ color: 'var(--text-muted)' }}>
              Shortcuts: A–D or 1–4 to answer · Arrow keys to navigate
            </span>
            <button
              type="button"
              disabled={currentIdx >= questions.length - 1}
              onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
              className="comic-btn comic-btn-primary px-5 py-2.5 text-sm"
            >
              Next
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ---------- READ VIEW (Strictly Read-Only · Fixed Correct Answers) ---------- */}
      {mode === 'read' && (
        <div className="space-y-4">
          <div className="comic-panel-sm px-4 py-2.5 flex items-center gap-2 text-xs sm:text-sm" style={{ color: 'var(--text-muted)' }}>
            <Lock className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-success)' }} />
            <span>
              <strong style={{ color: 'var(--text-main)' }}>Learning / Read mode:</strong> Correct answers are fixed and locked — you cannot change options here.
            </span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <VoiceInput
              value={readQuery}
              onChange={(v) => { setReadQuery(v); setReadPage(0); }}
              placeholder="Search question text, option, or number..."
              className="sm:max-w-md w-full"
            />
            {totalReadPages > 1 && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={safeReadPage === 0}
                  onClick={() => setReadPage((p) => Math.max(0, p - 1))}
                  className="comic-btn comic-btn-secondary px-3 py-1.5 text-xs"
                >
                  Prev
                </button>
                <span className="text-xs font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  Page {safeReadPage + 1} / {totalReadPages}
                </span>
                <button
                  type="button"
                  disabled={safeReadPage >= totalReadPages - 1}
                  onClick={() => setReadPage((p) => Math.min(totalReadPages - 1, p + 1))}
                  className="comic-btn comic-btn-secondary px-3 py-1.5 text-xs"
                >
                  Next
                </button>
              </div>
            )}
          </div>

          <div className="space-y-4">
            {readSlice.map(({ q, idx }) => (
              <article key={`${q.id}-${idx}`} className="comic-panel p-5 space-y-3.5">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-base sm:text-lg font-semibold leading-relaxed">
                    <span className="font-mono mr-2" style={{ color: 'var(--accent-primary)' }}>Q{q.id}.</span>
                    {q.question}
                  </p>
                  <button
                    type="button"
                    onClick={() => handleReadAloud(q)}
                    aria-label={speakingId === q.id ? 'Stop reading aloud' : 'Read question aloud'}
                    className="comic-btn comic-btn-secondary w-9 h-9 p-0 shrink-0"
                  >
                    {speakingId === q.id ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  </button>
                </div>

                {/* Non-interactive read-only options — fixed and unchangeable */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 select-text">
                  {q.options.map((opt, optIdx) => {
                    const isCorrect = q.answerIndex === optIdx;
                    return (
                      <div
                        key={optIdx}
                        className="p-3 rounded-lg border-2 text-left text-sm flex items-start gap-2.5"
                        style={{
                          borderColor: isCorrect ? 'var(--accent-success)' : 'var(--border-color)',
                          backgroundColor: isCorrect
                            ? 'color-mix(in srgb, var(--accent-success) 18%, var(--bg-panel))'
                            : 'var(--bg-recessed)',
                        }}
                      >
                        <span
                          className="font-mono font-bold shrink-0"
                          style={{ color: isCorrect ? 'var(--accent-success)' : 'var(--text-main)' }}
                        >
                          {LETTERS[optIdx] ?? optIdx + 1}.
                        </span>
                        <span className="flex-1 leading-snug">{opt}</span>
                        {isCorrect && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold shrink-0" style={{ color: 'var(--accent-success)' }}>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Correct
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {q.answerIndex === null && (
                  <p className="text-xs font-semibold" style={{ color: 'var(--accent-warn)' }}>
                    {readOnly
                      ? 'No answer key in source file.'
                      : 'No answer key in source file (edit in the JSON tab to add one).'}
                  </p>
                )}

                {q.explanation ? (
                  <p className="text-xs sm:text-sm leading-relaxed pt-1" style={{ color: 'var(--text-muted)' }}>
                    <span className="font-semibold" style={{ color: 'var(--text-main)' }}>Explanation: </span>
                    {q.explanation}
                  </p>
                ) : !readOnly && q.answerIndex !== null ? (
                  <div className="pt-1 flex items-center justify-between gap-2">
                    <span className="text-xs" style={{ color: 'var(--text-muted)' }}>No explanation saved yet.</span>
                    <button
                      type="button"
                      disabled={explainingIdx === idx}
                      onClick={() => void handleGenerateExplanation(idx, null)}
                      className="comic-btn comic-btn-secondary px-2.5 py-1 text-[11px]"
                    >
                      <Sparkles className="w-3 h-3" />
                      {explainingIdx === idx ? 'Explaining...' : 'Explain (2 lines)'}
                    </button>
                  </div>
                ) : null}
              </article>
            ))}
            {readSlice.length === 0 && (
              <div className="comic-panel p-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
                No questions match "{readQuery}".
              </div>
            )}
          </div>
        </div>
      )}

      {/* ---------- JSON VIEW (Inspect / Download / Replace / Edit) ---------- */}
      {!readOnly && mode === 'json' && (
        <section className="comic-panel p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs sm:text-sm" style={{ color: 'var(--text-muted)' }}>
              Edit JSON directly, copy it, download a backup, or load a replacement file.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={replaceFileRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  void handleReplaceJsonFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button type="button" onClick={() => replaceFileRef.current?.click()} className="comic-btn comic-btn-secondary px-3 py-1.5 text-xs">
                <Upload className="w-3.5 h-3.5" />
                Replace .json
              </button>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(jsonText);
                  onToast('Copied JSON to clipboard!');
                }}
                className="comic-btn comic-btn-secondary px-3 py-1.5 text-xs"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy
              </button>
              <button
                type="button"
                onClick={() => void handleSaveJsonEdits()}
                disabled={savingJson}
                className="comic-btn comic-btn-primary px-4 py-1.5 text-xs"
              >
                <Save className="w-3.5 h-3.5" />
                {savingJson ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>

          {jsonError && (
            <p className="text-xs font-semibold" style={{ color: 'var(--accent-danger)' }}>{jsonError}</p>
          )}

          <textarea
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            rows={20}
            spellCheck={false}
            className="comic-input w-full p-4 font-mono text-xs leading-relaxed"
          />
        </section>
      )}
    </div>
  );
}
