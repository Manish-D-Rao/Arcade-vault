import { useMemo, useRef, useState } from 'react';
import { BookOpen, Pencil, Play, Plus, Shuffle, Trash2, Upload } from 'lucide-react';
import { TagEditor } from '../components/TagEditor';
import { VoiceInput, VoiceTextarea } from '../components/VoiceField';
import { stripExtension } from '../lib/fileVault';
import { buildOneBitePreview, estimateReadTimeLabel } from '../lib/readerBlocks';
import { MAX_LEN, type NoteItem, type ReaderItem } from '../types';

interface NotesViewProps {
  notes: NoteItem[];
  onSave: (note: {
    id?: string;
    title: string;
    subject: string;
    content: string;
    tags: string[];
    isFlashcard: boolean;
    question: string;
    answer: string;
    mastery?: number;
    lastReviewedAt?: string;
  }) => Promise<NoteItem>;
  onDelete: (id: string) => Promise<void>;
  onOpenReader: (item: ReaderItem, autoListen?: boolean) => void;
  onOpenQuiz: () => void;
  onToast: (msg: string) => void;
  readOnly?: boolean;
}

export function NotesView({ notes, onSave, onDelete, onOpenReader, onOpenQuiz, onToast, readOnly = false }: NotesViewProps) {
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'cards'>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);

  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [content, setContent] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [isFlashcard, setIsFlashcard] = useState(true);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const flashcardCount = useMemo(() => notes.filter((n) => n.isFlashcard).length, [notes]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notes.filter((n) => {
      if (filterMode === 'cards' && !n.isFlashcard) return false;
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        n.subject.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [notes, search, filterMode]);

  const openNew = () => {
    setEditingId(undefined);
    setTitle('');
    setSubject('');
    setContent('');
    setTags([]);
    setIsFlashcard(true);
    setQuestion('');
    setAnswer('');
    setFormOpen(true);
  };

  const openEdit = (note: NoteItem) => {
    setEditingId(note.id);
    setTitle(note.title);
    setSubject(note.subject);
    setContent(note.content);
    setTags(note.tags);
    setIsFlashcard(note.isFlashcard);
    setQuestion(note.question);
    setAnswer(note.answer);
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      await onSave({ id: editingId, title, subject, content, tags, isFlashcard, question, answer });
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleImportTextFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    for (const file of files) {
      const text = await file.text();
      await onSave({
        title: stripExtension(file.name) || file.name,
        subject: 'Imported Note',
        content: text.slice(0, MAX_LEN.noteContent),
        tags: ['imported'],
        isFlashcard: false,
        question: '',
        answer: '',
      });
    }
    onToast(`Imported ${files.length} note file${files.length > 1 ? 's' : ''}`);
  };

  const toReader = (note: NoteItem): ReaderItem => ({
    id: note.id,
    source: 'note',
    title: note.title,
    kicker: note.subject || 'College Note',
    text: note.content || note.answer || note.title,
    tags: note.tags,
  });

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <VoiceInput
          value={search}
          onChange={setSearch}
          placeholder="Search notes, subjects, or #tags..."
          className="flex-1 min-w-[220px] max-w-sm"
        />
        <div className="flex flex-wrap items-center gap-2">
          {!readOnly && (
            <>
              <input
                ref={fileRef}
                type="file"
                multiple
                accept=".txt,.md,.markdown,.csv,.json"
                className="hidden"
                onChange={(e) => {
                  void handleImportTextFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="comic-btn comic-btn-secondary px-3.5 py-2 text-xs"
              >
                <Upload className="w-3.5 h-3.5" />
                Import .txt/.md
              </button>
            </>
          )}
          {(!readOnly || flashcardCount > 0) && (
            <button
              type="button"
              onClick={onOpenQuiz}
              className="comic-btn comic-btn-secondary px-3.5 py-2 text-xs"
              style={{ color: 'var(--accent-secondary)' }}
            >
              <Shuffle className="w-3.5 h-3.5" />
              Shuffle Quiz ({flashcardCount})
            </button>
          )}
          {!readOnly && (
            <button type="button" onClick={openNew} className="comic-btn comic-btn-primary px-4 py-2 text-xs">
              <Plus className="w-4 h-4" />
              New Note
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setFilterMode('all')} className={`comic-btn px-3 py-1.5 text-xs ${filterMode === 'all' ? 'comic-btn-primary' : 'comic-btn-secondary'}`}>
          All Notes ({notes.length})
        </button>
        <button type="button" onClick={() => setFilterMode('cards')} className={`comic-btn px-3 py-1.5 text-xs ${filterMode === 'cards' ? 'comic-btn-primary' : 'comic-btn-secondary'}`}>
          Flashcards ({flashcardCount})
        </button>
      </div>

      {!readOnly && formOpen && (
        <form onSubmit={handleSubmit} className="comic-panel p-5 space-y-4">
          <h3 className="font-display text-2xl font-bold">{editingId ? 'Edit Note' : 'New Bite-Sized Note'}</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <VoiceInput value={title} onChange={setTitle} placeholder="Note title" maxLength={MAX_LEN.title} />
            <VoiceInput value={subject} onChange={setSubject} placeholder="Subject (e.g. OS, Networks)" maxLength={MAX_LEN.subject} />
          </div>
          <VoiceTextarea
            value={content}
            onChange={setContent}
            placeholder="Write or dictate notes. Separate sections with blank lines or start with 'Key:' for highlighted takeaway blocks."
            rows={5}
            maxLength={MAX_LEN.noteContent}
          />
          <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={isFlashcard}
              onChange={(e) => setIsFlashcard(e.target.checked)}
              className="w-4 h-4 accent-cyan-400"
            />
            Include in Shuffle Quiz flashcards
          </label>
          {isFlashcard && (
            <div className="space-y-2.5">
              <VoiceInput value={question} onChange={setQuestion} placeholder="Question (optional — defaults to note title)" maxLength={MAX_LEN.question} />
              <VoiceTextarea value={answer} onChange={setAnswer} placeholder="Short answer revealed on flip" rows={2} maxLength={MAX_LEN.answer} />
            </div>
          )}
          <TagEditor tags={tags} onChange={setTags} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setFormOpen(false)} className="comic-btn comic-btn-secondary px-4 py-2 text-xs">
              Cancel
            </button>
            <button type="submit" disabled={saving || !title.trim()} className="comic-btn comic-btn-primary px-4 py-2 text-xs">
              {saving ? 'Saving...' : 'Save Note'}
            </button>
          </div>
        </form>
      )}

      {filtered.length === 0 && (readOnly || !formOpen) ? (
        <div className="comic-panel p-10 text-center space-y-3">
          <h3 className="font-display text-2xl font-bold">No Notes Yet</h3>
          <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--text-muted)' }}>
            {readOnly
              ? 'No shared notes match your current filter.'
              : 'Dictate quick revision notes, import `.txt`/`.md` files anytime, and flip flashcards with Shuffle Quiz.'}
          </p>
          {!readOnly && (
            <button type="button" onClick={openNew} className="comic-btn comic-btn-primary px-4 py-2 text-sm">
              <Plus className="w-4 h-4" />
              Create First Note
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filtered.map((note) => (
            <article key={note.id} className="comic-panel comic-card-interactive p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  <span className="truncate">{note.subject || 'General'}</span>
                  <span className="shrink-0">{estimateReadTimeLabel(note.content || note.answer)}</span>
                </div>
                <h3 className="font-display text-xl font-bold leading-snug">{note.title}</h3>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {buildOneBitePreview(note.content || note.answer || 'No preview text yet.', 140)}
                </p>
                {note.isFlashcard && (
                  <p className="text-xs font-mono tabular-nums font-semibold" style={{ color: 'var(--accent-success)' }}>
                    {readOnly ? 'Flashcard' : `Flashcard · Mastery ${note.mastery}/3`}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t-2" style={{ borderColor: 'var(--border-color)' }}>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenReader(toReader(note), false)}
                    className="comic-btn comic-btn-primary px-3 py-1.5 text-xs"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    Read
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenReader(toReader(note), true)}
                    aria-label={`Listen to ${note.title}`}
                    className="comic-btn comic-btn-secondary px-2.5 py-1.5 text-xs"
                  >
                    <Play className="w-3.5 h-3.5" />
                  </button>
                </div>
                {!readOnly && (
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => openEdit(note)} aria-label={`Edit ${note.title}`} className="p-1.5 hover:opacity-75 cursor-pointer" style={{ color: 'var(--text-muted)' }}>
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => void onDelete(note.id)} aria-label={`Delete ${note.title}`} className="p-1.5 hover:opacity-75 cursor-pointer" style={{ color: 'var(--accent-danger)' }}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
