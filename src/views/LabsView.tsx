import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Copy,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { BuiltInCodeEditor, type CodeSelectionInfo } from '../components/BuiltInCodeEditor';
import { TagEditor } from '../components/TagEditor';
import { VoiceInput, VoiceTextarea } from '../components/VoiceField';
import { detectLanguageFromFileName, formatCodeSnippet } from '../lib/codeFormatter';
import { stripExtension } from '../lib/fileVault';
import {
  LAB_LANGUAGES,
  LAB_STATUSES,
  MAX_LEN,
  type LabLanguage,
  type LabProgram,
  type LabStatus,
} from '../types';
import { getApiUrl } from '../lib/apiConfig';

interface LabsViewProps {
  labs: LabProgram[];
  onSave: (lab: {
    id?: string;
    title: string;
    subject: string;
    experimentNo: string;
    language: LabLanguage;
    code: string;
    notes: string;
    tags: string[];
    status: LabStatus;
  }) => Promise<LabProgram>;
  onDelete: (id: string) => Promise<void>;
  onToast: (msg: string) => void;
  focusLabId?: string | null;
  readOnly?: boolean;
}

const CLARIFY_CHIPS = [
  'Explain simply',
  'Step-by-step',
  'Find bugs',
  'Dry run example',
  'Time & space',
  'Viva questions',
];

async function requestLabClarification(payload: {
  title: string;
  language: string;
  code: string;
  selectedSnippet: string;
  question: string;
}): Promise<string> {
  const res = await fetch(getApiUrl('/api/lab/clarify'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    // ignore non-JSON error bodies
  }

  if (!res.ok) {
    const msg = typeof data.error === 'string' ? data.error : `Could not clarify code (HTTP ${res.status}).`;
    throw new Error(msg);
  }
  const answer = typeof data.answer === 'string' ? data.answer.trim() : '';
  if (!answer) {
    throw new Error('No clarification returned. Please try again.');
  }
  return answer;
}

export function LabsView({ labs, onSave, onDelete, onToast, focusLabId, readOnly = false }: LabsViewProps) {
  const [search, setSearch] = useState('');
  const [langFilter, setLangFilter] = useState<'All' | LabLanguage>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | LabStatus>('All');
  const [selectedId, setSelectedId] = useState<string | null>(focusLabId ?? labs[0]?.id ?? null);

  // Live inline editor buffer for the active lab
  const [inlineCode, setInlineCode] = useState('');
  const [savingInline, setSavingInline] = useState(false);
  const [selectionInfo, setSelectionInfo] = useState<CodeSelectionInfo | null>(null);

  // Inline code clarification state
  const [clarifyInput, setClarifyInput] = useState('');
  const [clarifyLoading, setClarifyLoading] = useState(false);
  const [clarifyError, setClarifyError] = useState<string | null>(null);
  const [clarifyAnswer, setClarifyAnswer] = useState<{ question: string; text: string; scope: string } | null>(null);
  const [copiedAnswer, setCopiedAnswer] = useState(false);

  // Draft editing state (for New Lab or editing title/subject/tags/notes)
  const [editing, setEditing] = useState<boolean>(false);
  const [draftId, setDraftId] = useState<string | undefined>(undefined);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [experimentNo, setExperimentNo] = useState('');
  const [language, setLanguage] = useState<LabLanguage>('C++');
  const [code, setCode] = useState('');
  const [notes, setNotes] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [status, setStatus] = useState<LabStatus>('Draft');
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (focusLabId) {
      setSelectedId(focusLabId);
      setEditing(false);
    }
  }, [focusLabId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return labs.filter((lab) => {
      if (langFilter !== 'All' && lab.language !== langFilter) return false;
      if (!readOnly && statusFilter !== 'All' && lab.status !== statusFilter) return false;
      if (!q) return true;
      return (
        lab.title.toLowerCase().includes(q) ||
        lab.subject.toLowerCase().includes(q) ||
        lab.language.toLowerCase().includes(q) ||
        lab.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [labs, search, langFilter, statusFilter, readOnly]);

  const activeLab = labs.find((l) => l.id === selectedId) ?? filtered[0] ?? null;

  // Sync live inline code buffer & clear previous selection/answer when switching labs
  useEffect(() => {
    if (!activeLab) {
      setInlineCode('');
      setSelectionInfo(null);
      return;
    }
    setInlineCode(activeLab.code);
    setSelectionInfo(null);
    setClarifyError(null);
    setClarifyAnswer(null);
    setClarifyInput('');
  }, [activeLab?.id]);

  // If active lab's saved code changes externally while clean, keep in sync
  const isInlineDirty = Boolean(activeLab && inlineCode !== activeLab.code);

  const openNew = () => {
    setDraftId(undefined);
    setTitle('');
    setSubject('');
    setExperimentNo('');
    setLanguage('C++');
    setCode('');
    setNotes('');
    setTags([]);
    setStatus('Draft');
    setEditing(true);
  };

  const openEdit = (lab: LabProgram) => {
    setDraftId(lab.id);
    setTitle(lab.title);
    setSubject(lab.subject);
    setExperimentNo(lab.experimentNo);
    setLanguage(lab.language);
    setCode(inlineCode || lab.code);
    setNotes(lab.notes);
    setTags(lab.tags);
    setStatus(lab.status);
    setEditing(true);
  };

  const handleSaveInlineCode = async () => {
    if (!activeLab || !isInlineDirty) return;
    setSavingInline(true);
    try {
      await onSave({
        id: activeLab.id,
        title: activeLab.title,
        subject: activeLab.subject,
        experimentNo: activeLab.experimentNo,
        language: activeLab.language,
        code: inlineCode,
        notes: activeLab.notes,
        tags: activeLab.tags,
        status: activeLab.status,
      });
    } finally {
      setSavingInline(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const saved = await onSave({
        id: draftId,
        title,
        subject,
        experimentNo,
        language,
        code,
        notes,
        tags,
        status,
      });
      setSelectedId(saved.id);
      setInlineCode(saved.code);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handleClarify = async (promptOverride?: string) => {
    if (!activeLab) return;
    const question = (promptOverride ?? clarifyInput).trim();
    if (!question) {
      setClarifyError('Type a question or tap one of the quick prompts.');
      return;
    }
    if (!inlineCode.trim() && !selectionInfo?.text.trim()) {
      setClarifyError('Write or paste some code in the editor first.');
      return;
    }

    setClarifyLoading(true);
    setClarifyError(null);
    const scopeLabel = selectionInfo
      ? selectionInfo.startLine === selectionInfo.endLine
        ? `Line ${selectionInfo.startLine}`
        : `Lines ${selectionInfo.startLine}–${selectionInfo.endLine}`
      : 'Full program';

    try {
      const answer = await requestLabClarification({
        title: activeLab.title,
        language: activeLab.language,
        code: inlineCode,
        selectedSnippet: selectionInfo?.text ?? '',
        question,
      });
      setClarifyAnswer({ question, text: answer, scope: scopeLabel });
      if (!promptOverride) setClarifyInput('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not clarify code right now.';
      setClarifyError(msg);
    } finally {
      setClarifyLoading(false);
    }
  };

  const handleAppendClarificationToNotes = async () => {
    if (!activeLab || !clarifyAnswer) return;
    const addition = `[${clarifyAnswer.question} · ${clarifyAnswer.scope}]\n${clarifyAnswer.text}`;
    const merged = activeLab.notes
      ? `${activeLab.notes.trim()}\n\n${addition}`.slice(0, MAX_LEN.labNotes)
      : addition.slice(0, MAX_LEN.labNotes);
    await onSave({
      id: activeLab.id,
      title: activeLab.title,
      subject: activeLab.subject,
      experimentNo: activeLab.experimentNo,
      language: activeLab.language,
      code: inlineCode,
      notes: merged,
      tags: activeLab.tags,
      status: activeLab.status,
    });
    onToast('Saved clarification to Viva Notes!');
  };

  const handleImportCodeFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    for (const file of files) {
      const text = await file.text();
      const detected = detectLanguageFromFileName(file.name) ?? 'C++';
      const formatted = formatCodeSnippet(text.slice(0, MAX_LEN.code), detected, 2);
      const saved = await onSave({
        title: stripExtension(file.name) || file.name,
        subject: 'Imported Lab',
        experimentNo: '',
        language: detected,
        code: formatted,
        notes: `Imported from ${file.name}. Add viva notes or tags anytime.`,
        tags: ['imported', detected.toLowerCase()],
        status: 'Draft',
      });
      setSelectedId(saved.id);
    }
    onToast(`Imported ${files.length} code file${files.length > 1 ? 's' : ''}`);
  };

  return (
    <div className="space-y-5 max-w-6xl">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <VoiceInput
          value={search}
          onChange={setSearch}
          placeholder="Search labs, subjects, or #tags..."
          className="flex-1 min-w-[220px] max-w-sm"
        />
        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".c,.cpp,.cc,.h,.hpp,.java,.py,.js,.jsx,.ts,.tsx,.sql,.html,.css,.txt"
              className="hidden"
              onChange={(e) => {
                void handleImportCodeFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="comic-btn comic-btn-secondary px-3.5 py-2 text-xs"
            >
              <Upload className="w-3.5 h-3.5" />
              Import Code
            </button>
            <button type="button" onClick={openNew} className="comic-btn comic-btn-primary px-4 py-2 text-xs">
              <Plus className="w-4 h-4" />
              New Lab
            </button>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={langFilter}
          onChange={(e) => setLangFilter(e.target.value as 'All' | LabLanguage)}
          className="comic-input px-3 py-1.5 text-xs font-semibold"
          aria-label="Filter by language"
        >
          <option value="All">All Languages</option>
          {LAB_LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
        {!readOnly && (['All', ...LAB_STATUSES] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatusFilter(s)}
            className={`comic-btn px-3 py-1.5 text-xs ${statusFilter === s ? 'comic-btn-primary' : 'comic-btn-secondary'}`}
          >
            {s}
          </button>
        ))}
      </div>

      {/* Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left List */}
        <aside className="lg:col-span-4 space-y-2.5">
          {filtered.length === 0 ? (
            <div className="comic-panel p-6 text-center space-y-2">
              <p className="font-display text-lg font-bold">No Labs Matched</p>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {readOnly
                  ? 'No shared lab programs match your current filters.'
                  : 'Import `.c`, `.cpp`, `.java`, `.py`, or `.js` files anytime or add a snippet manually.'}
              </p>
            </div>
          ) : (
            filtered.map((lab) => {
              const selected = (readOnly || !editing) && activeLab?.id === lab.id;
              return (
                <button
                  key={lab.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(lab.id);
                    setEditing(false);
                  }}
                  className="comic-panel-sm w-full p-4 text-left space-y-1.5 cursor-pointer transition-transform hover:-translate-y-0.5"
                  style={{
                    borderColor: selected ? 'var(--accent-primary)' : 'var(--ink)',
                    backgroundColor: selected ? 'var(--bg-surface)' : 'var(--bg-panel)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    <span>{[lab.experimentNo, lab.language].filter(Boolean).join(' · ')}</span>
                    {!readOnly && (
                      <span
                        style={{
                          color:
                            lab.status === 'Viva Ready'
                              ? 'var(--accent-success)'
                              : lab.status === 'Tested'
                                ? 'var(--accent-warn)'
                                : 'var(--text-muted)',
                        }}
                      >
                        {lab.status}
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-bold leading-snug">{lab.title}</p>
                  {(lab.subject || lab.tags.length > 0) && (
                    <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                      {lab.subject}
                      {lab.tags.length > 0 ? ` · ${lab.tags.slice(0, 3).map((t) => `#${t}`).join(' ')}` : ''}
                    </p>
                  )}
                </button>
              );
            })
          )}
        </aside>

        {/* Right Built-In Editor & Clarifier */}
        <section className="lg:col-span-8">
          {!readOnly && editing ? (
            <form onSubmit={handleSave} className="comic-panel p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-2xl font-bold">{draftId ? 'Edit Lab Details' : 'New Lab Program'}</h3>
                <button type="button" onClick={() => setEditing(false)} className="text-xs font-semibold hover:underline cursor-pointer" style={{ color: 'var(--text-muted)' }}>
                  Cancel
                </button>
              </div>
              <VoiceInput value={title} onChange={setTitle} placeholder="Program title (e.g. Quick Sort)" maxLength={MAX_LEN.title} />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <VoiceInput value={subject} onChange={setSubject} placeholder="Subject (e.g. DSA Lab)" maxLength={MAX_LEN.subject} />
                <VoiceInput value={experimentNo} onChange={setExperimentNo} placeholder="Exp # (e.g. Exp 05)" maxLength={MAX_LEN.experimentNo} />
                <select value={language} onChange={(e) => setLanguage(e.target.value as LabLanguage)} className="comic-input px-3 py-2 text-sm">
                  {LAB_LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
                </select>
              </div>

              <BuiltInCodeEditor
                value={code}
                language={language}
                onChange={setCode}
                onToast={onToast}
                minHeightClass="min-h-[240px]"
              />

              <VoiceTextarea value={notes} onChange={setNotes} placeholder="Viva notes, complexity, or edge cases..." rows={3} maxLength={MAX_LEN.labNotes} />

              <div className="flex flex-wrap items-center gap-2">
                {LAB_STATUSES.map((s) => (
                  <button key={s} type="button" onClick={() => setStatus(s)} className={`comic-btn px-3 py-1.5 text-xs ${status === s ? 'comic-btn-primary' : 'comic-btn-secondary'}`}>
                    {s}
                  </button>
                ))}
              </div>

              <TagEditor tags={tags} onChange={setTags} placeholder="Lab tags (e.g. recursion, viva)" />

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditing(false)} className="comic-btn comic-btn-secondary px-4 py-2 text-xs">
                  Cancel
                </button>
                <button type="submit" disabled={saving || !title.trim()} className="comic-btn comic-btn-primary px-4 py-2 text-xs">
                  {saving ? 'Saving...' : 'Save Lab (+XP)'}
                </button>
              </div>
            </form>
          ) : activeLab ? (
            <div className="comic-panel overflow-hidden">
              {/* Lab Header */}
              <div className="p-4 sm:p-5 space-y-2.5 border-b-2" style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-surface)' }}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <p className="text-xs font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {[activeLab.subject || 'Lab Program', activeLab.experimentNo, activeLab.language, readOnly ? '' : activeLab.status].filter(Boolean).join(' · ')}
                      {!readOnly && isInlineDirty && (
                        <span className="ml-2 font-bold" style={{ color: 'var(--accent-warn)' }}>
                          · Unsaved changes
                        </span>
                      )}
                    </p>
                    <h3 className="font-display text-2xl font-bold leading-tight">{activeLab.title}</h3>
                  </div>
                  {!readOnly && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEdit(activeLab)}
                        className="comic-btn comic-btn-secondary px-3 py-1.5 text-xs"
                      >
                        Details
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDelete(activeLab.id)}
                        aria-label="Delete lab"
                        className="comic-btn comic-btn-secondary w-8 h-8 p-0"
                        style={{ color: 'var(--accent-danger)' }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
                {activeLab.tags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-3 text-xs" style={{ color: 'var(--accent-primary)' }}>
                    {activeLab.tags.map((t) => <span key={t}>#{t}</span>)}
                  </div>
                )}
              </div>

              {/* Built-In Live Code Editor */}
              <div className="p-3 sm:p-4 space-y-4" style={{ backgroundColor: 'var(--bg-panel)' }}>
                <BuiltInCodeEditor
                  value={inlineCode}
                  language={activeLab.language}
                  onChange={setInlineCode}
                  onSave={() => void handleSaveInlineCode()}
                  saving={savingInline}
                  isDirty={isInlineDirty}
                  onSelectionChange={readOnly ? undefined : setSelectionInfo}
                  onToast={onToast}
                  minHeightClass="min-h-[300px]"
                  readOnly={readOnly}
                />

                {/* Inline Code Clarification Panel */}
                {!readOnly && (
                <div
                  className="p-4 rounded-xl border-2 space-y-3"
                  style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-surface)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-primary)' }} />
                      <h4 className="font-display text-lg font-bold leading-none">Clarify This Code</h4>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums" style={{ color: selectionInfo ? 'var(--accent-primary)' : 'var(--text-muted)' }}>
                      {selectionInfo
                        ? selectionInfo.startLine === selectionInfo.endLine
                          ? `Focused on Line ${selectionInfo.startLine}`
                          : `Focused on Lines ${selectionInfo.startLine}–${selectionInfo.endLine}`
                        : 'Full program (highlight lines to focus)'}
                    </span>
                  </div>

                  {/* Quick One-Tap Clarification Chips */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {CLARIFY_CHIPS.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        disabled={clarifyLoading}
                        onClick={() => void handleClarify(chip)}
                        className="comic-btn comic-btn-secondary px-2.5 py-1 text-[11px]"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>

                  {/* Custom Question Input */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <VoiceInput
                      value={clarifyInput}
                      onChange={setClarifyInput}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleClarify();
                        }
                      }}
                      placeholder={
                        selectionInfo
                          ? 'Ask about the selected lines...'
                          : 'Ask why a line works, how to fix an error, or dry-run...'
                      }
                      maxLength={1000}
                      className="flex-1"
                    />
                    <button
                      type="button"
                      disabled={clarifyLoading}
                      onClick={() => void handleClarify()}
                      className="comic-btn comic-btn-primary px-4 py-2.5 text-xs shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {clarifyLoading ? 'Thinking...' : 'Clarify'}
                    </button>
                  </div>

                  {clarifyError && (
                    <p className="text-xs font-semibold" style={{ color: 'var(--accent-danger)' }}>
                      {clarifyError}
                    </p>
                  )}

                  {clarifyAnswer && (
                    <div
                      className="p-3.5 rounded-lg border-2 space-y-2.5"
                      style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-recessed)' }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
                        <span className="truncate">
                          Q: {clarifyAnswer.question} · {clarifyAnswer.scope}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard.writeText(clarifyAnswer.text);
                              setCopiedAnswer(true);
                              onToast('Clarification copied');
                              window.setTimeout(() => setCopiedAnswer(false), 1500);
                            }}
                            className="comic-btn comic-btn-secondary px-2 py-1 text-[11px]"
                          >
                            {copiedAnswer ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                            {copiedAnswer ? 'Copied' : 'Copy'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleAppendClarificationToNotes()}
                            className="comic-btn comic-btn-secondary px-2 py-1 text-[11px]"
                          >
                            <BookmarkPlus className="w-3 h-3" />
                            Save to Notes
                          </button>
                          <button
                            type="button"
                            onClick={() => setClarifyAnswer(null)}
                            aria-label="Clear clarification"
                            className="comic-btn comic-btn-secondary w-7 h-7 p-0"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <p className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--text-main)' }}>
                        {clarifyAnswer.text}
                      </p>
                    </div>
                  )}
                </div>
                )}
              </div>

              {activeLab.notes && (
                <div className="p-4 sm:p-5 border-t-2 space-y-1.5" style={{ borderColor: 'var(--ink)' }}>
                  <p className="text-xs font-display font-bold" style={{ color: 'var(--accent-warn)' }}>Viva Notes</p>
                  <p className="text-sm leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--text-muted)' }}>
                    {activeLab.notes}
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="comic-panel p-10 text-center space-y-3">
              <h3 className="font-display text-2xl font-bold">{readOnly ? 'No Lab Programs Shared' : 'Lab Vault Ready'}</h3>
              <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--text-muted)' }}>
                {readOnly
                  ? 'The vault owner has not added any lab programs yet.'
                  : 'Write, format, and clarify lab programs right inside the built-in code editor, tag experiments, add voice-dictated viva notes, or import source files.'}
              </p>
              {!readOnly && (
                <button type="button" onClick={openNew} className="comic-btn comic-btn-primary px-4 py-2 text-sm">
                  <Plus className="w-4 h-4" />
                  Add First Lab
                </button>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
