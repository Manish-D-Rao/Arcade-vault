import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Briefcase,
  Calendar,
  Code2,
  CornerDownLeft,
  FolderOpen,
  ListChecks,
  Search,
  X,
} from 'lucide-react';
import { VoiceInput } from './VoiceField';
import type {
  FileRecord,
  InterviewItem,
  LabProgram,
  McqDeckMeta,
  McqQuestion,
  NoteItem,
  TimetableEntry,
} from '../types';

export type SearchScope = 'all' | 'labs' | 'notes' | 'mcqs' | 'interviews' | 'files' | 'timetable';

export type GlobalSearchSelection =
  | { kind: 'lab'; item: LabProgram }
  | { kind: 'note'; item: NoteItem }
  | { kind: 'mcqDeck'; deck: McqDeckMeta }
  | { kind: 'mcqQuestion'; deck: McqDeckMeta; questionIdx: number; question: McqQuestion }
  | { kind: 'interview'; item: InterviewItem }
  | { kind: 'file'; item: FileRecord }
  | { kind: 'timetable'; item: TimetableEntry };

interface SearchResultRow {
  id: string;
  scope: Exclude<SearchScope, 'all'>;
  title: string;
  subtitle: string;
  badge: string;
  selection: GlobalSearchSelection;
}

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  labs: LabProgram[];
  notes: NoteItem[];
  mcqDecks: McqDeckMeta[];
  interviews: InterviewItem[];
  files: FileRecord[];
  timetable: TimetableEntry[];
  onLoadDeckQuestions: (deckId: string) => Promise<McqQuestion[]>;
  onSelect: (sel: GlobalSearchSelection) => void;
}

const SCOPE_TABS: Array<{ id: SearchScope; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'labs', label: 'Labs' },
  { id: 'notes', label: 'Notes' },
  { id: 'mcqs', label: 'MCQs' },
  { id: 'interviews', label: 'Interview' },
  { id: 'files', label: 'Files' },
  { id: 'timetable', label: 'Classes' },
];

const MAX_RESULTS = 40;

function iconForScope(scope: Exclude<SearchScope, 'all'>) {
  switch (scope) {
    case 'labs':
      return Code2;
    case 'notes':
      return BookOpen;
    case 'mcqs':
      return ListChecks;
    case 'interviews':
      return Briefcase;
    case 'files':
      return FolderOpen;
    case 'timetable':
      return Calendar;
  }
}

export function GlobalSearchModal({
  open,
  onClose,
  labs,
  notes,
  mcqDecks,
  interviews,
  files,
  timetable,
  onLoadDeckQuestions,
  onSelect,
}: GlobalSearchModalProps) {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<SearchScope>('all');
  const [activeIndex, setActiveIndex] = useState(0);

  // Lazy in-memory index of loaded MCQ deck questions so Ctrl+K can search inside 100–300+ MCQs
  const [mcqCache, setMcqCache] = useState<Record<string, McqQuestion[]>>({});
  const [indexingMcqs, setIndexingMcqs] = useState(false);
  const activeListRef = useRef<HTMLDivElement | null>(null);
  const loadingDeckIdsRef = useRef<Set<string>>(new Set());

  // Reset highlight whenever modal opens
  useEffect(() => {
    if (!open) return;
    setActiveIndex(0);
  }, [open, query, scope]);

  // Lazily fetch uncached MCQ decks whenever Global Search opens so users can jump straight to any question
  useEffect(() => {
    if (!open || mcqDecks.length === 0) return;
    const missing = mcqDecks.filter(
      (d) => !mcqCache[d.id] && !loadingDeckIdsRef.current.has(d.id)
    );
    if (missing.length === 0) return;

    let cancelled = false;
    setIndexingMcqs(true);
    missing.forEach((d) => loadingDeckIdsRef.current.add(d.id));

    void Promise.all(
      missing.map(async (deck) => {
        try {
          const qs = await onLoadDeckQuestions(deck.id);
          return { id: deck.id, qs };
        } catch {
          return { id: deck.id, qs: [] as McqQuestion[] };
        }
      })
    ).then((loaded) => {
      if (cancelled) return;
      setMcqCache((prev) => {
        const next = { ...prev };
        loaded.forEach(({ id, qs }) => {
          next[id] = qs;
        });
        return next;
      });
      setIndexingMcqs(false);
    });

    return () => {
      cancelled = true;
      missing.forEach((d) => loadingDeckIdsRef.current.delete(d.id));
    };
  }, [open, mcqDecks, mcqCache, onLoadDeckQuestions]);

  // Drop stale cache entries if a deck was deleted
  useEffect(() => {
    const validIds = new Set(mcqDecks.map((d) => d.id));
    setMcqCache((prev) => {
      const keys = Object.keys(prev);
      if (keys.every((k) => validIds.has(k))) return prev;
      const next: Record<string, McqQuestion[]> = {};
      keys.forEach((k) => {
        if (validIds.has(k)) next[k] = prev[k];
      });
      return next;
    });
  }, [mcqDecks]);

  const results = useMemo<SearchResultRow[]>(() => {
    const needle = query.trim().toLowerCase();
    const out: SearchResultRow[] = [];

    const wants = (s: Exclude<SearchScope, 'all'>) => scope === 'all' || scope === s;
    const matchText = (parts: Array<string | undefined>) =>
      !needle || parts.some((p) => (p ?? '').toLowerCase().includes(needle));

    // When query is empty, show a quick jump preview of recent items across categories
    if (!needle) {
      if (wants('labs')) {
        labs.slice(0, scope === 'labs' ? 12 : 3).forEach((l) => {
          out.push({
            id: `lab-${l.id}`,
            scope: 'labs',
            title: l.title,
            subtitle: [l.subject, l.language, l.experimentNo ? `Exp ${l.experimentNo}` : ''].filter(Boolean).join(' · ') || 'Lab program',
            badge: 'Lab',
            selection: { kind: 'lab', item: l },
          });
        });
      }
      if (wants('notes')) {
        notes.slice(0, scope === 'notes' ? 12 : 3).forEach((n) => {
          out.push({
            id: `note-${n.id}`,
            scope: 'notes',
            title: n.title,
            subtitle: [n.subject, n.isFlashcard ? 'Flashcard' : 'Note'].filter(Boolean).join(' · '),
            badge: n.isFlashcard ? 'Card' : 'Note',
            selection: { kind: 'note', item: n },
          });
        });
      }
      if (wants('mcqs')) {
        mcqDecks.slice(0, scope === 'mcqs' ? 12 : 3).forEach((d) => {
          out.push({
            id: `deck-${d.id}`,
            scope: 'mcqs',
            title: d.title,
            subtitle: [d.subject || 'General', `${d.totalCount} MCQs`].join(' · '),
            badge: 'MCQ Deck',
            selection: { kind: 'mcqDeck', deck: d },
          });
        });
      }
      if (wants('interviews')) {
        interviews.slice(0, scope === 'interviews' ? 12 : 2).forEach((i) => {
          out.push({
            id: `int-${i.id}`,
            scope: 'interviews',
            title: i.title,
            subtitle: `${i.category} · ${i.difficulty} · ${i.status}`,
            badge: 'Interview',
            selection: { kind: 'interview', item: i },
          });
        });
      }
      if (wants('files')) {
        files.slice(0, scope === 'files' ? 12 : 2).forEach((f) => {
          out.push({
            id: `file-${f.id}`,
            scope: 'files',
            title: f.title,
            subtitle: [f.subject, f.kind, f.fileName].filter(Boolean).join(' · '),
            badge: f.kind,
            selection: { kind: 'file', item: f },
          });
        });
      }
      if (wants('timetable')) {
        timetable.slice(0, scope === 'timetable' ? 12 : 2).forEach((t) => {
          out.push({
            id: `tt-${t.id}`,
            scope: 'timetable',
            title: t.subject,
            subtitle: `${t.day} · ${t.startTime}–${t.endTime}${t.room ? ` · ${t.room}` : ''}`,
            badge: 'Class',
            selection: { kind: 'timetable', item: t },
          });
        });
      }
      return out.slice(0, MAX_RESULTS);
    }

    if (wants('labs')) {
      for (const l of labs) {
        if (matchText([l.title, l.subject, l.language, l.experimentNo, l.notes, l.code, ...l.tags])) {
          out.push({
            id: `lab-${l.id}`,
            scope: 'labs',
            title: l.title,
            subtitle: [l.subject, l.language, l.status].filter(Boolean).join(' · '),
            badge: 'Lab',
            selection: { kind: 'lab', item: l },
          });
        }
        if (out.length >= MAX_RESULTS) return out;
      }
    }

    if (wants('notes')) {
      for (const n of notes) {
        if (matchText([n.title, n.subject, n.content, n.question, n.answer, ...n.tags])) {
          out.push({
            id: `note-${n.id}`,
            scope: 'notes',
            title: n.title,
            subtitle: [n.subject, n.isFlashcard ? 'Flashcard' : 'Note', n.content.slice(0, 56)].filter(Boolean).join(' · '),
            badge: n.isFlashcard ? 'Card' : 'Note',
            selection: { kind: 'note', item: n },
          });
        }
        if (out.length >= MAX_RESULTS) return out;
      }
    }

    if (wants('mcqs')) {
      for (const deck of mcqDecks) {
        if (matchText([deck.title, deck.subject, deck.sourceName])) {
          out.push({
            id: `deck-${deck.id}`,
            scope: 'mcqs',
            title: deck.title,
            subtitle: `${deck.subject || 'General'} · ${deck.totalCount} MCQs`,
            badge: 'MCQ Deck',
            selection: { kind: 'mcqDeck', deck },
          });
        }
        const qs = mcqCache[deck.id] ?? [];
        for (let idx = 0; idx < qs.length; idx++) {
          const q = qs[idx];
          if (matchText([q.question, String(q.id), q.explanation, ...q.options])) {
            out.push({
              id: `mcq-${deck.id}-${idx}`,
              scope: 'mcqs',
              title: `Q${q.id}. ${q.question}`,
              subtitle: `${deck.title}${deck.subject ? ` · ${deck.subject}` : ''}`,
              badge: 'MCQ',
              selection: { kind: 'mcqQuestion', deck, questionIdx: idx, question: q },
            });
          }
          if (out.length >= MAX_RESULTS) return out;
        }
        if (out.length >= MAX_RESULTS) return out;
      }
    }

    if (wants('interviews')) {
      for (const i of interviews) {
        if (matchText([i.title, i.category, i.difficulty, i.status, i.approach, ...i.tags])) {
          out.push({
            id: `int-${i.id}`,
            scope: 'interviews',
            title: i.title,
            subtitle: `${i.category} · ${i.difficulty} · ${i.status}`,
            badge: 'Interview',
            selection: { kind: 'interview', item: i },
          });
        }
        if (out.length >= MAX_RESULTS) return out;
      }
    }

    if (wants('files')) {
      for (const f of files) {
        if (matchText([f.title, f.fileName, f.subject, f.notes, f.kind, ...f.tags])) {
          out.push({
            id: `file-${f.id}`,
            scope: 'files',
            title: f.title,
            subtitle: [f.subject, f.fileName].filter(Boolean).join(' · '),
            badge: f.kind,
            selection: { kind: 'file', item: f },
          });
        }
        if (out.length >= MAX_RESULTS) return out;
      }
    }

    if (wants('timetable')) {
      for (const t of timetable) {
        if (matchText([t.subject, t.day, t.room, t.instructor, t.kind])) {
          out.push({
            id: `tt-${t.id}`,
            scope: 'timetable',
            title: t.subject,
            subtitle: `${t.day} · ${t.startTime}–${t.endTime}${t.room ? ` · ${t.room}` : ''}`,
            badge: 'Class',
            selection: { kind: 'timetable', item: t },
          });
        }
        if (out.length >= MAX_RESULTS) return out;
      }
    }

    return out;
  }, [query, scope, labs, notes, mcqDecks, mcqCache, interviews, files, timetable]);

  // Keyboard navigation while modal is open
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (results.length > 0 ? (prev + 1) % results.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          results.length > 0 ? (prev - 1 + results.length) % results.length : 0
        );
      } else if (e.key === 'Enter' && results[activeIndex]) {
        e.preventDefault();
        onSelect(results[activeIndex].selection);
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, results, activeIndex, onClose, onSelect]);

  // Keep active row scrolled into view
  useEffect(() => {
    const el = activeListRef.current?.querySelector(`[data-search-idx="${activeIndex}"]`);
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center p-4 sm:pt-20"
      style={{ backgroundColor: 'rgba(5, 7, 13, 0.72)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Global search"
    >
      <div
        className="comic-panel w-full max-w-2xl overflow-hidden flex flex-col max-h-[82vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Search Bar */}
        <div
          className="p-3.5 sm:p-4 border-b-2 space-y-3"
          style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-surface)' }}
        >
          <div className="flex items-center gap-2.5">
            <Search className="w-5 h-5 shrink-0" style={{ color: 'var(--accent-primary)' }} />
            <VoiceInput
              value={query}
              onChange={setQuery}
              placeholder="Jump to any lab, note, MCQ question, interview topic, or file..."
              autoFocus
              ariaLabel="Search ArcadeVault"
            />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close global search"
              className="comic-btn comic-btn-secondary w-9 h-9 p-0 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {SCOPE_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setScope(t.id)}
                className={`comic-btn px-2.5 py-1 text-[11px] sm:text-xs ${
                  scope === t.id ? 'comic-btn-primary' : 'comic-btn-secondary'
                }`}
              >
                {t.label}
              </button>
            ))}
            {indexingMcqs && (
              <span className="ml-auto text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
                Indexing MCQs...
              </span>
            )}
          </div>
        </div>

        {/* Results List */}
        <div ref={activeListRef} className="overflow-y-auto p-2.5 sm:p-3 space-y-1.5 flex-1">
          {results.length === 0 ? (
            <div className="p-8 text-center text-sm space-y-1" style={{ color: 'var(--text-muted)' }}>
              <p className="font-semibold" style={{ color: 'var(--text-main)' }}>
                No matches for "{query}"
              </p>
              <p className="text-xs">Try another keyword or switch category filter above.</p>
            </div>
          ) : (
            results.map((row, idx) => {
              const Icon = iconForScope(row.scope);
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={row.id}
                  data-search-idx={idx}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onSelect(row.selection);
                    onClose();
                  }}
                  className="w-full p-3 rounded-lg border-2 text-left flex items-center gap-3 cursor-pointer transition-colors"
                  style={{
                    borderColor: isSelected ? 'var(--ink)' : 'transparent',
                    backgroundColor: isSelected ? 'var(--accent-primary)' : 'var(--bg-recessed)',
                    color: isSelected ? 'var(--text-on-accent)' : 'var(--text-main)',
                    boxShadow: isSelected ? '3px 3px 0 0 var(--shadow-color)' : 'none',
                  }}
                >
                  <span
                    className="w-8 h-8 rounded-md border-2 flex items-center justify-center shrink-0"
                    style={{
                      borderColor: isSelected ? 'var(--ink)' : 'var(--border-color)',
                      backgroundColor: isSelected ? 'var(--bg-panel)' : 'var(--bg-surface)',
                      color: isSelected ? 'var(--accent-primary)' : 'var(--text-main)',
                    }}
                  >
                    <Icon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate">{row.title}</p>
                    <p
                      className="text-xs truncate"
                      style={{
                        color: isSelected ? 'var(--text-on-accent)' : 'var(--text-muted)',
                        opacity: isSelected ? 0.85 : 1,
                      }}
                    >
                      {row.subtitle}
                    </p>
                  </div>
                  <span
                    className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded border shrink-0"
                    style={{
                      borderColor: isSelected ? 'var(--ink)' : 'var(--border-color)',
                      backgroundColor: isSelected ? 'var(--bg-panel)' : 'var(--bg-surface)',
                      color: 'var(--text-main)',
                    }}
                  >
                    {row.badge}
                  </span>
                  {isSelected && <CornerDownLeft className="w-3.5 h-3.5 shrink-0 hidden sm:block" />}
                </button>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div
          className="px-4 py-2 border-t-2 flex items-center justify-between gap-2 text-[11px] font-mono"
          style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-recessed)', color: 'var(--text-muted)' }}
        >
          <span>↑↓ Navigate · Enter to jump · Esc to close</span>
          <span>{results.length} result{results.length === 1 ? '' : 's'}</span>
        </div>
      </div>
    </div>
  );
}
