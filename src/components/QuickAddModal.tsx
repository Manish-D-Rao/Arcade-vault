import { useState } from 'react';
import { X } from 'lucide-react';
import {
  CLASS_KINDS,
  DAYS,
  FUN_KINDS,
  INTERVIEW_CATEGORIES,
  INTERVIEW_DIFFICULTIES,
  INTERVIEW_STATUSES,
  isSafeHttpUrl,
  LAB_LANGUAGES,
  LAB_STATUSES,
  MAX_LEN,
  type ClassKind,
  type DayOfWeek,
  type FunKind,
  type InterviewCategory,
  type InterviewDifficulty,
  type InterviewStatus,
  type LabLanguage,
  type LabStatus,
  type NavTab,
} from '../types';
import { TagEditor } from './TagEditor';
import { VoiceInput, VoiceTextarea } from './VoiceField';

type QuickKind = 'timetable' | 'lab' | 'note' | 'interview' | 'fun';

interface QuickAddModalProps {
  open: boolean;
  defaultTab: NavTab;
  onClose: () => void;
  onAddTimetable: (v: { day: DayOfWeek; startTime: string; endTime: string; subject: string; room: string; instructor: string; kind: ClassKind }) => Promise<void>;
  onAddLab: (v: { title: string; subject: string; experimentNo: string; language: LabLanguage; code: string; notes: string; tags: string[]; status: LabStatus }) => Promise<void>;
  onAddNote: (v: { title: string; subject: string; content: string; tags: string[]; isFlashcard: boolean; question: string; answer: string }) => Promise<void>;
  onAddInterview: (v: { title: string; category: InterviewCategory; difficulty: InterviewDifficulty; status: InterviewStatus; approach: string; link: string; tags: string[] }) => Promise<void>;
  onAddFun: (v: { title: string; kind: FunKind; content: string; url: string; tag: string }) => Promise<void>;
}

function initialKind(tab: NavTab): QuickKind {
  if (tab === 'timetable') return 'timetable';
  if (tab === 'labs') return 'lab';
  if (tab === 'interviews') return 'interview';
  if (tab === 'fun') return 'fun';
  return 'note';
}

export function QuickAddModal({
  open,
  defaultTab,
  onClose,
  onAddTimetable,
  onAddLab,
  onAddNote,
  onAddInterview,
  onAddFun,
}: QuickAddModalProps) {
  const [kind, setKind] = useState<QuickKind>(() => initialKind(defaultTab));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Common / section fields
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [url, setUrl] = useState('');

  // Timetable
  const [day, setDay] = useState<DayOfWeek>('Mon');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  const [room, setRoom] = useState('');
  const [instructor, setInstructor] = useState('');
  const [classKind, setClassKind] = useState<ClassKind>('Lecture');

  // Lab
  const [experimentNo, setExperimentNo] = useState('');
  const [language, setLanguage] = useState<LabLanguage>('C++');
  const [labStatus, setLabStatus] = useState<LabStatus>('Draft');
  const [labNotes, setLabNotes] = useState('');

  // Note / Flashcard
  const [isFlashcard, setIsFlashcard] = useState(true);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');

  // Interview
  const [category, setCategory] = useState<InterviewCategory>('DSA');
  const [difficulty, setDifficulty] = useState<InterviewDifficulty>('Medium');
  const [intStatus, setIntStatus] = useState<InterviewStatus>('To Prep');

  // Fun
  const [funKind, setFunKind] = useState<FunKind>('Meme Note');
  const [funTag, setFunTag] = useState('Chill');

  if (!open) return null;

  const reset = () => {
    setTitle('');
    setSubject('');
    setBody('');
    setTags([]);
    setUrl('');
    setRoom('');
    setInstructor('');
    setExperimentNo('');
    setLabNotes('');
    setQuestion('');
    setAnswer('');
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (kind !== 'timetable' && !title.trim()) {
      setError('Give it a short title first.');
      return;
    }
    if (kind === 'timetable' && !subject.trim()) {
      setError('Enter a subject name.');
      return;
    }
    if ((kind === 'interview' || kind === 'fun') && url.trim() && !isSafeHttpUrl(url)) {
      setError('Links must start with http:// or https://');
      return;
    }

    setSaving(true);
    try {
      if (kind === 'timetable') {
        await onAddTimetable({ day, startTime, endTime, subject, room, instructor, kind: classKind });
      } else if (kind === 'lab') {
        await onAddLab({ title, subject, experimentNo, language, code: body, notes: labNotes, tags, status: labStatus });
      } else if (kind === 'note') {
        await onAddNote({ title, subject, content: body, tags, isFlashcard, question, answer });
      } else if (kind === 'interview') {
        await onAddInterview({ title, category, difficulty, status: intStatus, approach: body, link: url, tags });
      } else {
        await onAddFun({ title, kind: funKind, content: body, url, tag: funTag });
      }
      reset();
      onClose();
    } catch {
      setError('Could not save right now. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const kinds: { id: QuickKind; label: string }[] = [
    { id: 'note', label: 'Note' },
    { id: 'lab', label: 'Lab' },
    { id: 'timetable', label: 'Class' },
    { id: 'interview', label: 'Interview' },
    { id: 'fun', label: 'Fun' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(5, 7, 13, 0.74)' }}
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        className="comic-panel w-full max-w-xl max-h-[88vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-4 flex items-center justify-between gap-3 border-b-2"
          style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-surface)' }}
        >
          <h2 className="font-display text-xl font-bold">Quick Add</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="comic-btn comic-btn-secondary w-9 h-9 p-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <div className="flex flex-wrap gap-2">
            {kinds.map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => {
                  setKind(k.id);
                  setError(null);
                }}
                className={`comic-btn px-3 py-1.5 text-xs ${
                  kind === k.id ? 'comic-btn-primary' : 'comic-btn-secondary'
                }`}
              >
                {k.label}
              </button>
            ))}
          </div>

          {kind === 'timetable' ? (
            <>
              <VoiceInput value={subject} onChange={setSubject} placeholder="Subject (e.g. Data Structures)" maxLength={MAX_LEN.timetableSubject} autoFocus />
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <select value={day} onChange={(e) => setDay(e.target.value as DayOfWeek)} className="comic-input px-3 py-2 text-sm">
                  {DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
                <select value={classKind} onChange={(e) => setClassKind(e.target.value as ClassKind)} className="comic-input px-3 py-2 text-sm">
                  {CLASS_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
                </select>
                <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="comic-input px-2.5 py-2 text-sm font-mono tabular-nums" />
                <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="comic-input px-2.5 py-2 text-sm font-mono tabular-nums" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <VoiceInput value={room} onChange={setRoom} placeholder="Room / Lab (e.g. CS-204)" maxLength={MAX_LEN.room} />
                <VoiceInput value={instructor} onChange={setInstructor} placeholder="Instructor (optional)" maxLength={MAX_LEN.instructor} />
              </div>
            </>
          ) : (
            <VoiceInput value={title} onChange={setTitle} placeholder="Title (type or speak)" maxLength={MAX_LEN.title} autoFocus />
          )}

          {kind === 'lab' && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <VoiceInput value={subject} onChange={setSubject} placeholder="Subject" maxLength={MAX_LEN.subject} />
                <VoiceInput value={experimentNo} onChange={setExperimentNo} placeholder="Exp # (e.g. Exp 03)" maxLength={MAX_LEN.experimentNo} />
                <select value={language} onChange={(e) => setLanguage(e.target.value as LabLanguage)} className="comic-input px-3 py-2 text-sm">
                  {LAB_LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
                </select>
              </div>
              <VoiceTextarea value={body} onChange={setBody} placeholder="Paste or dictate your lab code snippet..." rows={6} maxLength={MAX_LEN.code} textareaClassName="font-mono text-xs" />
              <VoiceTextarea value={labNotes} onChange={setLabNotes} placeholder="Viva notes / edge cases (optional)" rows={2} maxLength={MAX_LEN.labNotes} />
              <div className="flex flex-wrap gap-2">
                {LAB_STATUSES.map((s) => (
                  <button key={s} type="button" onClick={() => setLabStatus(s)} className={`comic-btn px-3 py-1.5 text-xs ${labStatus === s ? 'comic-btn-primary' : 'comic-btn-secondary'}`}>
                    {s}
                  </button>
                ))}
              </div>
              <TagEditor tags={tags} onChange={setTags} />
            </>
          )}

          {kind === 'note' && (
            <>
              <VoiceInput value={subject} onChange={setSubject} placeholder="Subject (e.g. OS, DBMS)" maxLength={MAX_LEN.subject} />
              <VoiceTextarea value={body} onChange={setBody} placeholder="Write or dictate bite-sized notes. Use blank lines or bullets for auto comic blocks..." rows={5} maxLength={MAX_LEN.noteContent} />
              <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                <input type="checkbox" checked={isFlashcard} onChange={(e) => setIsFlashcard(e.target.checked)} className="w-4 h-4 accent-cyan-400" />
                Also make this a Flashcard for Shuffle Quiz
              </label>
              {isFlashcard && (
                <div className="space-y-2.5">
                  <VoiceInput value={question} onChange={setQuestion} placeholder="Flashcard question (optional — defaults to title)" maxLength={MAX_LEN.question} />
                  <VoiceTextarea value={answer} onChange={setAnswer} placeholder="Short flashcard answer" rows={2} maxLength={MAX_LEN.answer} />
                </div>
              )}
              <TagEditor tags={tags} onChange={setTags} />
            </>
          )}

          {kind === 'interview' && (
            <>
              <div className="grid grid-cols-3 gap-2.5">
                <select value={category} onChange={(e) => setCategory(e.target.value as InterviewCategory)} className="comic-input px-2.5 py-2 text-sm">
                  {INTERVIEW_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as InterviewDifficulty)} className="comic-input px-2.5 py-2 text-sm">
                  {INTERVIEW_DIFFICULTIES.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
                <select value={intStatus} onChange={(e) => setIntStatus(e.target.value as InterviewStatus)} className="comic-input px-2.5 py-2 text-sm">
                  {INTERVIEW_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <VoiceTextarea value={body} onChange={setBody} placeholder="Approach, hints, and complexity..." rows={4} maxLength={MAX_LEN.approach} />
              <VoiceInput value={url} onChange={setUrl} placeholder="Problem / reference link (https://...)" maxLength={MAX_LEN.url} type="url" />
              <TagEditor tags={tags} onChange={setTags} />
            </>
          )}

          {kind === 'fun' && (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <select value={funKind} onChange={(e) => setFunKind(e.target.value as FunKind)} className="comic-input px-3 py-2 text-sm">
                  {FUN_KINDS.filter((f) => f !== 'Image').map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
                <VoiceInput value={funTag} onChange={setFunTag} placeholder="Tag (e.g. Memes, Music)" maxLength={MAX_LEN.funTag} />
              </div>
              <VoiceTextarea value={body} onChange={setBody} placeholder="Caption, joke, or note..." rows={3} maxLength={MAX_LEN.funContent} />
              <VoiceInput value={url} onChange={setUrl} placeholder="Link URL (https://... optional)" maxLength={MAX_LEN.url} type="url" />
            </>
          )}

          {error && <p className="text-xs font-semibold" style={{ color: 'var(--accent-danger)' }}>{error}</p>}
        </div>

        <div
          className="px-5 py-3.5 flex items-center justify-end gap-2.5 border-t-2"
          style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-surface)' }}
        >
          <button type="button" onClick={onClose} className="comic-btn comic-btn-secondary px-4 py-2 text-xs">
            Cancel
          </button>
          <button type="submit" disabled={saving} className="comic-btn comic-btn-primary px-4 py-2 text-xs">
            {saving ? 'Saving...' : 'Save Entry'}
          </button>
        </div>
      </form>
    </div>
  );
}
