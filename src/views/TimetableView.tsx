import { useMemo, useState } from 'react';
import { Clock, MapPin, Pencil, Plus, Trash2, User } from 'lucide-react';
import { VoiceInput } from '../components/VoiceField';
import {
  buildSem6Grid,
  SEM6_COURSES_LEGEND,
  SEM6_META,
  SEM6_PERIODS,
  type LabBatch,
  type Sem6GridCell,
} from '../data/sem6Data';
import {
  CLASS_KINDS,
  DAYS,
  getTodayDayOfWeek,
  MAX_LEN,
  type ClassKind,
  type DayOfWeek,
  type TimetableEntry,
} from '../types';

interface TimetableViewProps {
  entries: TimetableEntry[];
  onSave: (entry: {
    id?: string;
    day: DayOfWeek;
    startTime: string;
    endTime: string;
    subject: string;
    room: string;
    instructor: string;
    kind: ClassKind;
  }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onImportSem6: (batch: LabBatch) => Promise<void>;
  readOnly?: boolean;
}

const CELL_ACCENT: Record<Sem6GridCell['kind'], string> = {
  Lecture: 'var(--accent-primary)',
  Lab: 'var(--accent-success)',
  Tutorial: 'var(--accent-warn)',
  Study: 'var(--accent-secondary)',
  Break: 'var(--text-muted)',
  Free: 'var(--text-muted)',
};

export function TimetableView({ entries, onSave, onDelete, readOnly = false }: TimetableViewProps) {
  const todayDay = useMemo(() => getTodayDayOfWeek(), []);
  const [batch, setBatch] = useState<LabBatch>(SEM6_META.defaultBatch);
  const [hoveredCell, setHoveredCell] = useState<Sem6GridCell | null>(null);
  const [pinnedCell, setPinnedCell] = useState<Sem6GridCell | null>(null);

  // Custom extra slots (study blocks / overrides saved in Firestore)
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [day, setDay] = useState<DayOfWeek>(todayDay);
  const [startTime, setStartTime] = useState('17:00');
  const [endTime, setEndTime] = useState('18:00');
  const [subject, setSubject] = useState('');
  const [room, setRoom] = useState('');
  const [instructor, setInstructor] = useState('');
  const [kind, setKind] = useState<ClassKind>('Study');
  const [saving, setSaving] = useState(false);

  const gridRows = useMemo(() => buildSem6Grid(batch), [batch]);
  const activeInspect = hoveredCell ?? pinnedCell;

  const customSlots = useMemo(
    () =>
      entries
        .filter((e) => !e.id.startsWith('sem6_tt_'))
        .sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || a.startTime.localeCompare(b.startTime)),
    [entries]
  );

  const startNew = () => {
    setEditingId(null);
    setDay(todayDay);
    setStartTime('17:00');
    setEndTime('18:00');
    setSubject('');
    setRoom('');
    setInstructor('');
    setKind('Study');
    setFormOpen(true);
  };

  const startEdit = (slot: TimetableEntry) => {
    setEditingId(slot.id);
    setDay(slot.day);
    setStartTime(slot.startTime);
    setEndTime(slot.endTime);
    setSubject(slot.subject);
    setRoom(slot.room);
    setInstructor(slot.instructor);
    setKind(slot.kind);
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim()) return;
    setSaving(true);
    try {
      await onSave({ id: editingId ?? undefined, day, startTime, endTime, subject, room, instructor, kind });
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header Strip */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="font-display text-2xl sm:text-3xl font-bold leading-tight">
            {SEM6_META.title} · {SEM6_META.homeRoom} · {batch === 'Both' ? 'All Batches' : `Batch ${batch}`}
          </h2>
          <p className="text-xs sm:text-sm" style={{ color: 'var(--text-muted)' }}>
            Hover any slot (or tap on mobile) to see full course code, faculty & room · Electives: {SEM6_META.electives.join(' / ')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {(['B1', 'B2', 'Both'] as LabBatch[]).map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => setBatch(b)}
              className={`comic-btn px-3 py-1.5 text-xs ${batch === b ? 'comic-btn-primary' : 'comic-btn-secondary'}`}
            >
              {b === 'Both' ? 'All Batches' : `Batch ${b}`}
            </button>
          ))}
          {!readOnly && (
            <button type="button" onClick={startNew} className="comic-btn comic-btn-primary px-3.5 py-1.5 text-xs">
              <Plus className="w-3.5 h-3.5" />
              Add Study Block
            </button>
          )}
        </div>
      </div>

      {/* Live Hover / Tap Inspector Card */}
      <section
        className="comic-panel-sm p-4 min-h-[78px] flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
        style={{ backgroundColor: 'var(--bg-surface)' }}
      >
        {activeInspect && activeInspect.kind !== 'Free' && activeInspect.kind !== 'Break' ? (
          <>
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums" style={{ color: CELL_ACCENT[activeInspect.kind] }}>
                <span className="font-bold">{activeInspect.code}</span>
                <span style={{ color: 'var(--text-muted)' }}>· {activeInspect.courseType}</span>
                {pinnedCell?.id === activeInspect.id && !hoveredCell && (
                  <span style={{ color: 'var(--accent-warn)' }}>· Pinned</span>
                )}
              </div>
              <h3 className="font-display text-xl font-bold leading-snug">{activeInspect.title}</h3>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm shrink-0" style={{ color: 'var(--text-muted)' }}>
              <span className="inline-flex items-center gap-1.5 font-mono tabular-nums" style={{ color: 'var(--text-main)' }}>
                <Clock className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
                {activeInspect.time}
              </span>
              <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--text-main)' }}>
                <MapPin className="w-4 h-4" style={{ color: 'var(--accent-success)' }} />
                {activeInspect.room}
              </span>
              <span className="inline-flex items-center gap-1.5 max-w-xs truncate">
                <User className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-secondary)' }} />
                <span className="truncate">{activeInspect.faculty}</span>
              </span>
            </div>
          </>
        ) : (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            {activeInspect?.kind === 'Break'
              ? 'Lunch break — grab food and recharge (1:00–1:55 PM).'
              : activeInspect?.title && activeInspect.title !== '—' && activeInspect.title !== 'No Class'
                ? `${activeInspect.title} · ${activeInspect.time}`
                : `Today is ${todayDay}. Hover or tap any class box below to view its course code, exact timing, room number, and faculty.`}
          </p>
        )}
      </section>

      {/* Built-in Interactive Period Grid */}
      <section className="comic-panel overflow-x-auto">
        <table className="w-full border-collapse min-w-[820px] text-center">
          <thead>
            <tr style={{ backgroundColor: 'var(--bg-recessed)' }}>
              <th
                className="py-3 px-3 text-xs font-display font-bold border-b-2 border-r-2 w-24 sticky left-0 z-10"
                style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-recessed)' }}
              >
                Day
              </th>
              {SEM6_PERIODS.map((p) => (
                <th
                  key={p.key}
                  className="py-3 px-2 text-[11px] font-mono font-semibold tabular-nums border-b-2 border-r-2 last:border-r-0"
                  style={{
                    borderColor: 'var(--ink)',
                    color: p.isBreak ? 'var(--accent-warn)' : 'var(--text-muted)',
                    width: p.isBreak ? '72px' : undefined,
                  }}
                >
                  {p.isBreak ? 'Lunch' : p.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {gridRows.map(({ day: rowDay, cells }) => {
              const isToday = rowDay === todayDay;
              return (
                <tr key={rowDay}>
                  <th
                    className="py-3.5 px-3 font-display text-sm font-bold border-b-2 border-r-2 sticky left-0 z-10 text-left"
                    style={{
                      borderColor: 'var(--ink)',
                      backgroundColor: isToday ? 'var(--accent-primary)' : 'var(--bg-surface)',
                      color: isToday ? 'var(--text-on-accent)' : 'var(--text-main)',
                    }}
                  >
                    {rowDay}
                    {isToday ? ' *' : ''}
                  </th>

                  {cells.map((cell) => {
                    if (cell.kind === 'Break') {
                      return (
                        <td
                          key={cell.id}
                          onMouseEnter={() => setHoveredCell(cell)}
                          onMouseLeave={() => setHoveredCell(null)}
                          className="border-b-2 border-r-2 text-[10px] font-mono"
                          style={{
                            borderColor: 'var(--ink)',
                            backgroundColor: 'var(--bg-recessed)',
                            color: 'var(--text-muted)',
                          }}
                        >
                          1:00–1:55
                        </td>
                      );
                    }

                    const isFree = cell.kind === 'Free';
                    const isActive = activeInspect?.id === cell.id;

                    return (
                      <td
                        key={cell.id}
                        colSpan={cell.colSpan ?? 1}
                        onMouseEnter={() => setHoveredCell(cell)}
                        onMouseLeave={() => setHoveredCell(null)}
                        onClick={() => setPinnedCell((prev) => (prev?.id === cell.id ? null : cell))}
                        className={`p-2 border-b-2 border-r-2 last:border-r-0 align-middle transition-colors ${
                          isFree ? 'cursor-default' : 'cursor-pointer'
                        }`}
                        style={{
                          borderColor: 'var(--ink)',
                          backgroundColor: isActive && !isFree
                            ? 'var(--bg-surface)'
                            : isFree
                              ? 'var(--bg-recessed)'
                              : 'var(--bg-panel)',
                          boxShadow: isActive && !isFree ? `inset 0 0 0 2px ${CELL_ACCENT[cell.kind]}` : 'none',
                        }}
                      >
                        {isFree ? (
                          <span className="text-[11px] opacity-55" style={{ color: 'var(--text-muted)' }}>
                            {cell.short}
                          </span>
                        ) : (
                          <div className="space-y-0.5 py-1">
                            <p
                              className="font-display text-sm font-bold leading-tight"
                              style={{ color: CELL_ACCENT[cell.kind] }}
                            >
                              {cell.short}
                            </p>
                            <p className="text-[10px] font-mono tabular-nums truncate" style={{ color: 'var(--text-muted)' }}>
                              {cell.room}
                            </p>
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {/* Inline Custom Study Block Editor */}
      {!readOnly && formOpen && (
        <form onSubmit={handleSubmit} className="comic-panel p-5 space-y-4">
          <h3 className="font-display text-xl font-bold">{editingId ? 'Edit Study Block' : 'Add Personal Study Block'}</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <VoiceInput value={subject} onChange={setSubject} placeholder="Title (e.g. DSA Practice, ML Revision)" maxLength={MAX_LEN.timetableSubject} className="sm:col-span-2" />
            <select value={day} onChange={(e) => setDay(e.target.value as DayOfWeek)} className="comic-input px-3 py-2 text-sm">
              {DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <select value={kind} onChange={(e) => setKind(e.target.value as ClassKind)} className="comic-input px-3 py-2 text-sm">
              {CLASS_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="comic-input px-3 py-2 text-sm font-mono tabular-nums" aria-label="Start time" />
            <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="comic-input px-3 py-2 text-sm font-mono tabular-nums" aria-label="End time" />
            <VoiceInput value={room} onChange={setRoom} placeholder="Place (e.g. Library)" maxLength={MAX_LEN.room} />
            <VoiceInput value={instructor} onChange={setInstructor} placeholder="Note (optional)" maxLength={MAX_LEN.instructor} />
          </div>
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => setFormOpen(false)} className="comic-btn comic-btn-secondary px-4 py-2 text-xs">Cancel</button>
            <button type="submit" disabled={saving || !subject.trim()} className="comic-btn comic-btn-primary px-4 py-2 text-xs">
              {saving ? 'Saving...' : 'Save Block'}
            </button>
          </div>
        </form>
      )}

      {/* Personal Extra Study Blocks (if any) */}
      {customSlots.length > 0 && (
        <section className="comic-panel p-5 space-y-3">
          <h3 className="font-display text-xl font-bold">Your Extra Study Blocks</h3>
          <div className="divide-y-2" style={{ borderColor: 'var(--border-color)' }}>
            {customSlots.map((slot) => (
              <div key={slot.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold truncate">{slot.subject}</p>
                  <p className="text-xs font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {slot.day} · {slot.startTime}–{slot.endTime} · {slot.kind} {slot.room ? `· ${slot.room}` : ''}
                  </p>
                </div>
                {!readOnly && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button type="button" onClick={() => startEdit(slot)} aria-label={`Edit ${slot.subject}`} className="p-1.5 hover:opacity-75 cursor-pointer" style={{ color: 'var(--text-muted)' }}>
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => void onDelete(slot.id)} aria-label={`Delete ${slot.subject}`} className="p-1.5 hover:opacity-75 cursor-pointer" style={{ color: 'var(--accent-danger)' }}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Compact Course & Faculty Reference Table */}
      <section className="comic-panel overflow-x-auto">
        <div className="px-5 py-3 border-b-2 flex items-center justify-between" style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-surface)' }}>
          <h3 className="font-display text-lg font-bold">Course & Faculty Reference</h3>
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Advisor: {SEM6_META.advisor}</span>
        </div>
        <table className="w-full text-left text-xs sm:text-sm border-collapse min-w-[640px]">
          <thead>
            <tr style={{ backgroundColor: 'var(--bg-recessed)', color: 'var(--text-muted)' }}>
              <th className="py-2.5 px-4 font-semibold border-b-2" style={{ borderColor: 'var(--ink)' }}>Tag</th>
              <th className="py-2.5 px-4 font-semibold border-b-2" style={{ borderColor: 'var(--ink)' }}>Code</th>
              <th className="py-2.5 px-4 font-semibold border-b-2" style={{ borderColor: 'var(--ink)' }}>Course</th>
              <th className="py-2.5 px-4 font-semibold border-b-2" style={{ borderColor: 'var(--ink)' }}>Faculty / Staff</th>
              <th className="py-2.5 px-4 font-semibold border-b-2" style={{ borderColor: 'var(--ink)' }}>Room</th>
            </tr>
          </thead>
          <tbody>
            {SEM6_COURSES_LEGEND.map((item) => (
              <tr key={item.short} className="border-b last:border-b-0" style={{ borderColor: 'var(--border-color)' }}>
                <td className="py-2.5 px-4 font-display font-bold whitespace-nowrap" style={{ color: 'var(--accent-primary)' }}>{item.short}</td>
                <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap">{item.code}</td>
                <td className="py-2.5 px-4 font-semibold">{item.title}</td>
                <td className="py-2.5 px-4" style={{ color: 'var(--text-muted)' }}>{item.faculty}</td>
                <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap">{item.room}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
