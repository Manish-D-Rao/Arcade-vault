import { useMemo, useState } from 'react';
import { BookOpen, ExternalLink, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { TagEditor } from '../components/TagEditor';
import { VoiceInput, VoiceTextarea } from '../components/VoiceField';
import { buildOneBitePreview } from '../lib/readerBlocks';
import {
  INTERVIEW_CATEGORIES,
  INTERVIEW_DIFFICULTIES,
  INTERVIEW_STATUSES,
  isSafeHttpUrl,
  MAX_LEN,
  type InterviewCategory,
  type InterviewDifficulty,
  type InterviewItem,
  type InterviewStatus,
  type ReaderItem,
} from '../types';

interface InterviewsViewProps {
  items: InterviewItem[];
  onSave: (item: {
    id?: string;
    title: string;
    category: InterviewCategory;
    difficulty: InterviewDifficulty;
    status: InterviewStatus;
    approach: string;
    link: string;
    tags: string[];
  }) => Promise<InterviewItem>;
  onDelete: (id: string) => Promise<void>;
  onOpenReader: (item: ReaderItem, autoListen?: boolean) => void;
  readOnly?: boolean;
}

export function InterviewsView({ items, onSave, onDelete, onOpenReader, readOnly = false }: InterviewsViewProps) {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'All' | InterviewCategory>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | InterviewStatus>('All');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<InterviewCategory>('DSA');
  const [difficulty, setDifficulty] = useState<InterviewDifficulty>('Medium');
  const [status, setStatus] = useState<InterviewStatus>('To Prep');
  const [approach, setApproach] = useState('');
  const [link, setLink] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (catFilter !== 'All' && item.category !== catFilter) return false;
      if (!readOnly && statusFilter !== 'All' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.approach.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [items, search, catFilter, statusFilter, readOnly]);

  const openNew = () => {
    setEditingId(undefined);
    setTitle('');
    setCategory('DSA');
    setDifficulty('Medium');
    setStatus('To Prep');
    setApproach('');
    setLink('');
    setTags([]);
    setError(null);
    setFormOpen(true);
  };

  const openEdit = (item: InterviewItem) => {
    setEditingId(item.id);
    setTitle(item.title);
    setCategory(item.category);
    setDifficulty(item.difficulty);
    setStatus(item.status);
    setApproach(item.approach);
    setLink(item.link);
    setTags(item.tags);
    setError(null);
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Enter a topic or question title.');
      return;
    }
    if (link.trim() && !isSafeHttpUrl(link)) {
      setError('Links must start with http:// or https://');
      return;
    }
    setSaving(true);
    try {
      await onSave({ id: editingId, title, category, difficulty, status, approach, link, tags });
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const toReader = (item: InterviewItem): ReaderItem => ({
    id: item.id,
    source: 'interview',
    title: item.title,
    kicker: readOnly
      ? `${item.category} · ${item.difficulty}`
      : `${item.category} · ${item.difficulty} · ${item.status}`,
    text: item.approach || item.title,
    tags: item.tags,
    link: item.link || undefined,
  });

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <VoiceInput
          value={search}
          onChange={setSearch}
          placeholder="Search DSA, OS, HR topics..."
          className="flex-1 min-w-[220px] max-w-sm"
        />
        {!readOnly && (
          <button type="button" onClick={openNew} className="comic-btn comic-btn-primary px-4 py-2 text-xs">
            <Plus className="w-4 h-4" />
            Add Topic
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {(['All', ...INTERVIEW_CATEGORIES] as const).map((c) => (
          <button key={c} type="button" onClick={() => setCatFilter(c)} className={`comic-btn px-3 py-1.5 text-xs ${catFilter === c ? 'comic-btn-primary' : 'comic-btn-secondary'}`}>
            {c}
          </button>
        ))}
        {!readOnly && (
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'All' | InterviewStatus)}
            className="comic-input px-3 py-1.5 text-xs font-semibold"
            aria-label="Filter by status"
          >
            <option value="All">All Statuses</option>
            {INTERVIEW_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        )}
      </div>

      {!readOnly && formOpen && (
        <form onSubmit={handleSubmit} className="comic-panel p-5 space-y-4">
          <h3 className="font-display text-2xl font-bold">{editingId ? 'Edit Interview Topic' : 'Add Interview Topic'}</h3>
          <VoiceInput value={title} onChange={setTitle} placeholder="Problem or question title" maxLength={MAX_LEN.interviewTitle} />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <select value={category} onChange={(e) => setCategory(e.target.value as InterviewCategory)} className="comic-input px-3 py-2 text-sm">
              {INTERVIEW_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as InterviewDifficulty)} className="comic-input px-3 py-2 text-sm">
              {INTERVIEW_DIFFICULTIES.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <select value={status} onChange={(e) => setStatus(e.target.value as InterviewStatus)} className="comic-input px-3 py-2 text-sm">
              {INTERVIEW_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <VoiceTextarea value={approach} onChange={setApproach} placeholder="Approach, hints, edge cases, and complexity..." rows={5} maxLength={MAX_LEN.approach} />
          <VoiceInput value={link} onChange={setLink} placeholder="Reference URL (https://... optional)" maxLength={MAX_LEN.url} type="url" />
          <TagEditor tags={tags} onChange={setTags} />
          {error && <p className="text-xs font-semibold" style={{ color: 'var(--accent-danger)' }}>{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setFormOpen(false)} className="comic-btn comic-btn-secondary px-4 py-2 text-xs">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="comic-btn comic-btn-primary px-4 py-2 text-xs">
              {saving ? 'Saving...' : 'Save Topic'}
            </button>
          </div>
        </form>
      )}

      {filtered.length === 0 && (readOnly || !formOpen) ? (
        <div className="comic-panel p-10 text-center space-y-3">
          <h3 className="font-display text-2xl font-bold">{readOnly ? 'No Interview Topics Shared' : 'Interview Deck Is Clear'}</h3>
          <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--text-muted)' }}>
            {readOnly
              ? 'No shared interview prep topics match your current filter.'
              : 'Log DSA patterns, OS/DBMS concepts, HR stories, and project talking points so you can skim or listen before interviews.'}
          </p>
          {!readOnly && (
            <button type="button" onClick={openNew} className="comic-btn comic-btn-primary px-4 py-2 text-sm">
              <Plus className="w-4 h-4" />
              Add First Topic
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filtered.map((item) => (
            <article key={item.id} className="comic-panel comic-card-interactive p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  <span>{item.category} · {item.difficulty}</span>
                  {!readOnly && (
                    <span
                      style={{
                        color:
                          item.status === 'Confident'
                            ? 'var(--accent-success)'
                            : item.status === 'Practicing'
                              ? 'var(--accent-warn)'
                              : 'var(--text-muted)',
                      }}
                    >
                      {item.status}
                    </span>
                  )}
                </div>
                <h3 className="font-display text-xl font-bold leading-snug">{item.title}</h3>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {buildOneBitePreview(item.approach || 'Add your approach notes or dictate a quick summary.', 150)}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t-2" style={{ borderColor: 'var(--border-color)' }}>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => onOpenReader(toReader(item), false)} className="comic-btn comic-btn-primary px-3 py-1.5 text-xs">
                    <BookOpen className="w-3.5 h-3.5" />
                    Read
                  </button>
                  <button type="button" onClick={() => onOpenReader(toReader(item), true)} aria-label={`Listen to ${item.title}`} className="comic-btn comic-btn-secondary px-2.5 py-1.5 text-xs">
                    <Play className="w-3.5 h-3.5" />
                  </button>
                  {item.link && (
                    <a href={item.link} target="_blank" rel="noopener noreferrer" aria-label="Open link" className="comic-btn comic-btn-secondary px-2.5 py-1.5 text-xs">
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
                {!readOnly && (
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => openEdit(item)} aria-label={`Edit ${item.title}`} className="p-1.5 hover:opacity-75 cursor-pointer" style={{ color: 'var(--text-muted)' }}>
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => void onDelete(item.id)} aria-label={`Delete ${item.title}`} className="p-1.5 hover:opacity-75 cursor-pointer" style={{ color: 'var(--accent-danger)' }}>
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
