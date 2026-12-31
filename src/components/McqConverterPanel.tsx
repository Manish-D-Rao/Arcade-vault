import { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  Download,
  FileJson,
  FileUp,
  Save,
  Sparkles,
  X,
} from 'lucide-react';
import { SEM6_SUBJECTS } from '../data/sem6Data';
import {
  extractMcqsFromSource,
  MCQ_JSON_TEMPLATE,
  parseAndValidateMcqJson,
  stripFileExtension,
  triggerJsonDownload,
  triggerTemplateDownload,
  type ExtractionProgress,
} from '../lib/mcqExtractor';
import { VoiceInput, VoiceTextarea } from './VoiceField';
import { MAX_LEN, type McqDeckJson, type McqQuestion } from '../types';

interface McqConverterPanelProps {
  initialMode?: 'file' | 'json';
  onCancel: () => void;
  onSaveDeck: (deck: {
    title: string;
    subject: string;
    sourceName: string;
    questions: McqQuestion[];
  }) => Promise<void>;
  onToast: (msg: string) => void;
}

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

export function McqConverterPanel({
  initialMode = 'file',
  onCancel,
  onSaveDeck,
  onToast,
}: McqConverterPanelProps) {
  const [inputMode, setInputMode] = useState<'file' | 'paste' | 'json'>(initialMode);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [pastedText, setPastedText] = useState('');
  const [rawJsonInput, setRawJsonInput] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [extracting, setExtracting] = useState(false);
  const [progress, setProgress] = useState<ExtractionProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Result stage after conversion / JSON validation
  const [draft, setDraft] = useState<{
    sourceName: string;
    questions: McqQuestion[];
    answerKeyApplied: number;
    usedScannedPdfFallback: boolean;
  } | null>(null);
  const [draftTab, setDraftTab] = useState<'review' | 'json'>('review');
  const [draftJsonText, setDraftJsonText] = useState('');
  const [draftJsonError, setDraftJsonError] = useState<string | null>(null);
  const [showMissingOnly, setShowMissingOnly] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const jsonFileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const handleFilePicked = async (file: File | undefined) => {
    if (!file) return;
    setError(null);

    if (!title.trim()) {
      setTitle(stripFileExtension(file.name) || 'MCQ Deck');
    }

    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (ext === 'json' || file.type === 'application/json') {
      const text = await file.text();
      const validated = parseAndValidateMcqJson(text, title.trim() || stripFileExtension(file.name), subject.trim());
      if (!validated.ok) {
        setError(validated.error);
        return;
      }
      setTitle(validated.deck.title);
      setSubject(validated.deck.subject);
      setDraft({
        sourceName: file.name,
        questions: validated.deck.questions,
        answerKeyApplied: 0,
        usedScannedPdfFallback: false,
      });
      setDraftJsonText(JSON.stringify(validated.deck, null, 2));
      setDraftTab('review');
      return;
    }

    setSelectedFile(file);
    setInputMode('file');
  };

  const handleStartConvert = async () => {
    setError(null);
    if (inputMode === 'json') {
      const validated = parseAndValidateMcqJson(
        rawJsonInput,
        title.trim() || 'Imported MCQ Deck',
        subject.trim()
      );
      if (!validated.ok) {
        setError(validated.error);
        return;
      }
      setTitle(validated.deck.title);
      setSubject(validated.deck.subject);
      setDraft({
        sourceName: 'Pasted JSON',
        questions: validated.deck.questions,
        answerKeyApplied: 0,
        usedScannedPdfFallback: false,
      });
      setDraftJsonText(JSON.stringify(validated.deck, null, 2));
      setDraftTab('review');
      return;
    }

    if (inputMode === 'file' && !selectedFile) {
      setError('Upload a PDF, Word (.docx), or text file first.');
      return;
    }
    if (inputMode === 'paste' && pastedText.trim().length < 20) {
      setError('Paste at least one full MCQ before converting.');
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setExtracting(true);
    setProgress({ stage: 'reading', current: 0, total: 1, foundCount: 0, message: 'Preparing file...' });

    try {
      const res = await extractMcqsFromSource({
        file: inputMode === 'file' ? selectedFile ?? undefined : undefined,
        pastedText: inputMode === 'paste' ? pastedText : undefined,
        title: title.trim(),
        subject: subject.trim(),
        signal: controller.signal,
        onProgress: setProgress,
      });

      const finalDeck: McqDeckJson = {
        title: res.title,
        subject: res.subject,
        questions: res.questions,
      };
      setTitle(res.title);
      setSubject(res.subject);
      setDraft({
        sourceName: res.sourceName,
        questions: res.questions,
        answerKeyApplied: res.answerKeyApplied,
        usedScannedPdfFallback: res.usedScannedPdfFallback,
      });
      setDraftJsonText(JSON.stringify(finalDeck, null, 2));
      setDraftTab('review');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Conversion cancelled.');
      } else {
        setError(err instanceof Error ? err.message : 'Conversion failed. Please try again.');
      }
    } finally {
      setExtracting(false);
      abortRef.current = null;
    }
  };

  const handleSetDraftAnswer = (qIdx: number, optIdx: number) => {
    if (!draft) return;
    const nextQuestions = draft.questions.map((q, i) =>
      i === qIdx ? { ...q, answerIndex: optIdx } : q
    );
    setDraft({ ...draft, questions: nextQuestions });
    setDraftJsonText(JSON.stringify({ title: title.trim() || 'MCQ Deck', subject: subject.trim(), questions: nextQuestions }, null, 2));
  };

  const handleApplyRawJsonEdit = () => {
    if (!draft) return;
    const validated = parseAndValidateMcqJson(draftJsonText, title.trim() || 'MCQ Deck', subject.trim());
    if (!validated.ok) {
      setDraftJsonError(validated.error);
      return;
    }
    setDraftJsonError(null);
    setTitle(validated.deck.title);
    setSubject(validated.deck.subject);
    setDraft({ ...draft, questions: validated.deck.questions });
    setDraftJsonText(JSON.stringify(validated.deck, null, 2));
    onToast('Validated JSON updated.');
  };

  const handleSaveAndOpen = async () => {
    if (!draft) return;
    setSaving(true);
    setError(null);
    try {
      await onSaveDeck({
        title: title.trim() || 'Untitled MCQ Deck',
        subject: subject.trim(),
        sourceName: draft.sourceName,
        questions: draft.questions,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save deck.');
    } finally {
      setSaving(false);
    }
  };

  const progressPct = progress && progress.total > 0
    ? Math.min(100, Math.round((progress.current / progress.total) * 100))
    : 12;

  /* ---------- Post-Conversion Review & JSON Export Stage ---------- */
  if (draft) {
    const total = draft.questions.length;
    const answered = draft.questions.filter((q) => q.answerIndex !== null).length;
    const missingCount = total - answered;
    const visibleQuestions = showMissingOnly
      ? draft.questions
          .map((q, idx) => ({ q, idx }))
          .filter(({ q }) => q.answerIndex === null)
      : draft.questions.map((q, idx) => ({ q, idx }));

    const currentExport: McqDeckJson = {
      title: title.trim() || 'Untitled MCQ Deck',
      subject: subject.trim(),
      questions: draft.questions,
    };

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={() => setDraft(null)} className="comic-btn comic-btn-secondary px-3.5 py-2 text-xs">
            <ArrowLeft className="w-3.5 h-3.5" />
            Convert Another
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => triggerJsonDownload(currentExport)}
              className="comic-btn comic-btn-secondary px-3.5 py-2 text-xs"
            >
              <Download className="w-3.5 h-3.5" />
              Download JSON
            </button>
            <button
              type="button"
              onClick={() => void handleSaveAndOpen()}
              disabled={saving}
              className="comic-btn comic-btn-primary px-4 py-2 text-xs sm:text-sm"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save Deck & Open'}
            </button>
          </div>
        </div>

        {/* Summary & Deck Details */}
        <section className="comic-panel p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>Deck Title</label>
              <VoiceInput value={title} onChange={setTitle} placeholder="e.g. Compiler Design Unit 1 MCQs" maxLength={MAX_LEN.title} />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>Subject</label>
              <VoiceInput value={subject} onChange={setSubject} placeholder="e.g. Machine Learning" maxLength={MAX_LEN.subject} listId="mcq-subjects-list" />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm font-mono tabular-nums pt-1">
            <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--accent-success)' }}>
              <CheckCircle2 className="w-4 h-4" />
              {total} MCQs ready
            </span>
            <span style={{ color: 'var(--text-muted)' }}>·</span>
            <span>{answered} with verified answers</span>
            {draft.answerKeyApplied > 0 && (
              <>
                <span style={{ color: 'var(--text-muted)' }}>·</span>
                <span style={{ color: 'var(--accent-primary)' }}>{draft.answerKeyApplied} matched from end key</span>
              </>
            )}
            {missingCount > 0 && (
              <>
                <span style={{ color: 'var(--text-muted)' }}>·</span>
                <span className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--accent-warn)' }}>
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {missingCount} missing answer
                </span>
              </>
            )}
          </div>

          {error && <p className="text-xs font-semibold" style={{ color: 'var(--accent-danger)' }}>{error}</p>}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDraftTab('review')}
                className={`comic-btn px-3.5 py-1.5 text-xs ${draftTab === 'review' ? 'comic-btn-primary' : 'comic-btn-secondary'}`}
              >
                Preview & Fix Answers
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraftJsonText(JSON.stringify(currentExport, null, 2));
                  setDraftJsonError(null);
                  setDraftTab('json');
                }}
                className={`comic-btn px-3.5 py-1.5 text-xs ${draftTab === 'json' ? 'comic-btn-primary' : 'comic-btn-secondary'}`}
              >
                <FileJson className="w-3.5 h-3.5" />
                Valid JSON
              </button>
            </div>

            {draftTab === 'review' && missingCount > 0 && (
              <button
                type="button"
                onClick={() => setShowMissingOnly((v) => !v)}
                className={`comic-btn px-3 py-1.5 text-xs ${showMissingOnly ? 'comic-btn-primary' : 'comic-btn-secondary'}`}
              >
                {showMissingOnly ? 'Show All Questions' : `Show Missing (${missingCount})`}
              </button>
            )}
          </div>
        </section>

        {draftTab === 'json' ? (
          <section className="comic-panel p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Validated JSON ready to download, copy, or tweak before saving.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(draftJsonText);
                    onToast('JSON copied to clipboard!');
                  }}
                  className="comic-btn comic-btn-secondary px-3 py-1.5 text-xs"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy
                </button>
                <button
                  type="button"
                  onClick={handleApplyRawJsonEdit}
                  className="comic-btn comic-btn-primary px-3 py-1.5 text-xs"
                >
                  Validate & Apply
                </button>
              </div>
            </div>
            {draftJsonError && (
              <p className="text-xs font-semibold" style={{ color: 'var(--accent-danger)' }}>{draftJsonError}</p>
            )}
            <textarea
              value={draftJsonText}
              onChange={(e) => setDraftJsonText(e.target.value)}
              rows={18}
              spellCheck={false}
              className="comic-input w-full p-3.5 font-mono text-xs leading-relaxed"
            />
          </section>
        ) : (
          <div className="space-y-4">
            {visibleQuestions.slice(0, 60).map(({ q, idx }) => (
              <article key={`${q.id}-${idx}`} className="comic-panel-sm p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm sm:text-[15px] font-semibold leading-relaxed">
                    <span className="font-mono mr-2" style={{ color: 'var(--accent-primary)' }}>Q{q.id}.</span>
                    {q.question}
                  </p>
                  {q.answerIndex === null && (
                    <span className="text-xs font-semibold shrink-0" style={{ color: 'var(--accent-warn)' }}>
                      Pick answer
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {q.options.map((opt, optIdx) => {
                    const isAns = q.answerIndex === optIdx;
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        onClick={() => handleSetDraftAnswer(idx, optIdx)}
                        className="p-2.5 rounded-lg border-2 text-left text-xs sm:text-sm flex items-start gap-2 cursor-pointer transition-colors"
                        style={{
                          borderColor: isAns ? 'var(--accent-success)' : 'var(--ink)',
                          backgroundColor: isAns ? 'color-mix(in srgb, var(--accent-success) 16%, var(--bg-panel))' : 'var(--bg-recessed)',
                          color: 'var(--text-main)',
                        }}
                      >
                        <span className="font-mono font-bold shrink-0">{LETTERS[optIdx] ?? optIdx + 1}.</span>
                        <span className="flex-1">{opt}</span>
                        {isAns && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--accent-success)' }} />}
                      </button>
                    );
                  })}
                </div>
              </article>
            ))}
            {visibleQuestions.length > 60 && (
              <p className="text-xs text-center" style={{ color: 'var(--text-muted)' }}>
                Showing first 60 of {visibleQuestions.length} questions in preview. All {total} questions will be saved and exported in your JSON.
              </p>
            )}
          </div>
        )}
      </div>
    );
  }

  /* ---------- Upload / Paste / JSON Input Stage ---------- */
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onCancel} className="comic-btn comic-btn-secondary px-3.5 py-2 text-xs">
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Decks
        </button>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => { setInputMode('file'); setError(null); }}
            className={`comic-btn px-3 py-1.5 text-xs ${inputMode === 'file' ? 'comic-btn-primary' : 'comic-btn-secondary'}`}
          >
            PDF / Word File
          </button>
          <button
            type="button"
            onClick={() => { setInputMode('paste'); setError(null); }}
            className={`comic-btn px-3 py-1.5 text-xs ${inputMode === 'paste' ? 'comic-btn-primary' : 'comic-btn-secondary'}`}
          >
            Paste Text
          </button>
          <button
            type="button"
            onClick={() => { setInputMode('json'); setError(null); }}
            className={`comic-btn px-3 py-1.5 text-xs ${inputMode === 'json' ? 'comic-btn-primary' : 'comic-btn-secondary'}`}
          >
            Import JSON
          </button>
        </div>
      </div>

      <section className="comic-panel p-5 sm:p-6 space-y-5">
        <div className="space-y-1">
          <h3 className="font-display text-2xl font-bold">
            {inputMode === 'json' ? 'Import Valid MCQ JSON' : 'Convert MCQ PDF or Word Document to JSON'}
          </h3>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            {inputMode === 'json'
              ? 'Load an exported .json deck directly into Read & Practice without re-running extraction.'
              : 'Handles 100–300+ MCQs in batches and auto-detects inline answers, bold/marked options, and end-of-document answer keys.'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>Deck Title (optional)</label>
            <VoiceInput value={title} onChange={setTitle} placeholder="Auto-filled from file name" maxLength={MAX_LEN.title} />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>Subject</label>
            <VoiceInput value={subject} onChange={setSubject} placeholder="e.g. Cloud Computing, DSA" maxLength={MAX_LEN.subject} listId="mcq-subjects-list" />
          </div>
        </div>

        <datalist id="mcq-subjects-list">
          {SEM6_SUBJECTS.map((s) => <option key={s} value={s} />)}
          <option value="DSA & Aptitude" />
          <option value="Core CS" />
        </datalist>

        {inputMode === 'file' ? (
          <div
            onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              void handleFilePicked(e.dataTransfer.files[0]);
            }}
            className="p-8 rounded-xl border-2 border-dashed text-center space-y-3 transition-colors"
            style={{
              borderColor: isDragging ? 'var(--accent-primary)' : 'var(--border-color)',
              backgroundColor: 'var(--bg-recessed)',
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.txt,.md,.json"
              className="hidden"
              onChange={(e) => {
                void handleFilePicked(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <FileUp className="w-8 h-8 mx-auto" style={{ color: 'var(--accent-primary)' }} />
            {selectedFile ? (
              <div className="space-y-1">
                <p className="font-semibold text-sm">{selectedFile.name}</p>
                <p className="text-xs font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {(selectedFile.size / 1024).toFixed(1)} KB
                </p>
                <button
                  type="button"
                  onClick={() => setSelectedFile(null)}
                  className="text-xs font-semibold hover:underline cursor-pointer"
                  style={{ color: 'var(--accent-danger)' }}
                >
                  Remove file
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-sm font-semibold">Drop your MCQ .pdf, .docx, .txt, or .json file here</p>
                <button type="button" onClick={() => fileInputRef.current?.click()} className="comic-btn comic-btn-secondary px-4 py-2 text-xs">
                  Browse Files
                </button>
              </div>
            )}
          </div>
        ) : inputMode === 'paste' ? (
          <VoiceTextarea
            value={pastedText}
            onChange={setPastedText}
            rows={10}
            placeholder={'Paste MCQs here (with inline answers or an Answer Key at the bottom)...\n\n1. Which phase produces tokens?\nA) Parsing  B) Lexing  C) Linking  D) Loading\nAnswer: B'}
          />
        ) : (
          <div className="space-y-4">
            {/* Downloadable Exact JSON Template */}
            <div
              className="p-4 rounded-xl border-2 space-y-3"
              style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-recessed)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <p className="text-xs sm:text-sm font-bold">Exact MCQ JSON Template</p>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    Download this file and follow the same keys for 100–300+ MCQs.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      triggerTemplateDownload();
                      onToast('Downloaded mcq-template.json');
                    }}
                    className="comic-btn comic-btn-primary px-3 py-1.5 text-xs"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Template
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(JSON.stringify(MCQ_JSON_TEMPLATE, null, 2));
                      onToast('Template JSON copied!');
                    }}
                    className="comic-btn comic-btn-secondary px-3 py-1.5 text-xs"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copy
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRawJsonInput(JSON.stringify(MCQ_JSON_TEMPLATE, null, 2));
                      setError(null);
                      onToast('Loaded template into editor');
                    }}
                    className="comic-btn comic-btn-secondary px-3 py-1.5 text-xs"
                  >
                    <FileJson className="w-3.5 h-3.5" />
                    Fill Editor
                  </button>
                </div>
              </div>

              <pre
                className="p-3 rounded-lg border text-[11px] sm:text-xs font-mono leading-relaxed overflow-x-auto max-h-52"
                style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-panel)', color: 'var(--text-main)' }}
              >
                {JSON.stringify(MCQ_JSON_TEMPLATE, null, 2)}
              </pre>

              <p className="text-[11px] sm:text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                <span className="font-semibold" style={{ color: 'var(--text-main)' }}>Fields:</span>{' '}
                <code className="font-mono">title</code>, <code className="font-mono">subject</code>, and <code className="font-mono">questions</code> array. Each item uses <code className="font-mono">id</code> (number), <code className="font-mono">question</code> (string), <code className="font-mono">options</code> (4 strings), <code className="font-mono">answerIndex</code> (<code className="font-mono">0</code>=A, <code className="font-mono">1</code>=B, <code className="font-mono">2</code>=C, <code className="font-mono">3</code>=D, or <code className="font-mono">null</code> if unknown), and optional <code className="font-mono">explanation</code>. You can also write <code className="font-mono">"answer": "B"</code> instead of <code className="font-mono">answerIndex</code>.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                Paste JSON below or upload a .json file
              </label>
              <div>
                <input
                  ref={jsonFileInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    void handleFilePicked(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => jsonFileInputRef.current?.click()}
                  className="comic-btn comic-btn-secondary px-3 py-1.5 text-xs"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  Upload .json File
                </button>
              </div>
            </div>

            <textarea
              value={rawJsonInput}
              onChange={(e) => setRawJsonInput(e.target.value)}
              rows={10}
              spellCheck={false}
              placeholder={'Paste your MCQ JSON following the template above...'}
              className="comic-input w-full p-3.5 font-mono text-xs leading-relaxed"
            />
          </div>
        )}

        {extracting && progress && (
          <div className="space-y-2 p-4 rounded-xl border-2" style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-recessed)' }}>
            <div className="flex items-center justify-between gap-3 text-xs font-semibold">
              <span>{progress.message}</span>
              <span className="font-mono tabular-nums" style={{ color: 'var(--accent-primary)' }}>
                {progress.foundCount > 0 ? `${progress.foundCount} found · ` : ''}{progressPct}%
              </span>
            </div>
            <div className="h-3 rounded-md border overflow-hidden" style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-panel)' }}>
              <div className="h-full boss-bar-fill" style={{ width: `${Math.max(6, progressPct)}%`, backgroundColor: 'var(--accent-primary)' }} />
            </div>
          </div>
        )}

        {error && (
          <p className="text-xs sm:text-sm font-semibold" style={{ color: 'var(--accent-danger)' }}>
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2">
          {extracting ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="comic-btn comic-btn-secondary px-4 py-2.5 text-xs"
            >
              <X className="w-4 h-4" />
              Cancel
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleStartConvert()}
              className="comic-btn comic-btn-primary px-5 py-2.5 text-sm"
            >
              <Sparkles className="w-4 h-4" />
              {inputMode === 'json' ? 'Validate & Preview JSON' : 'Convert to Valid JSON'}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
