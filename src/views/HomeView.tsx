import { useMemo, useState } from 'react';
import {
  BookOpen,
  Briefcase,
  Calendar,
  CheckCircle2,
  Clock,
  Code2,
  Compass,
  Dice5,
  FileText,
  FileUp,
  Flame,
  Folder,
  ListChecks,
  Lock,
  Palette,
  Play,
  RefreshCw,
  Rocket,
  Trash2,
} from 'lucide-react';
import { buildSem6Timetable, SEM6_META, type LabBatch } from '../data/sem6Data';
import { buildOneBitePreview, estimateReadTimeLabel } from '../lib/readerBlocks';
import {
  computeRank,
  getDailyQuests,
  getTodayDayOfWeek,
  THEMES,
  type FileRecord,
  type InterviewItem,
  type LabProgram,
  type NavTab,
  type NoteItem,
  type ReaderItem,
  type RecentVisitItem,
  type RecentVisitKind,
  type ThemeId,
  type TimetableEntry,
  type UserProfile,
} from '../types';

function formatRelativeVisitTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

function recentKindMeta(kind: RecentVisitKind): {
  label: string;
  color: string;
  icon: React.ReactNode;
} {
  switch (kind) {
    case 'folder':
      return {
        label: 'Folder',
        color: 'var(--accent-warn)',
        icon: <Folder className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-warn)' }} />,
      };
    case 'file':
      return {
        label: 'File',
        color: 'var(--accent-primary)',
        icon: <FileText className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-primary)' }} />,
      };
    case 'lab':
      return {
        label: 'Lab',
        color: 'var(--accent-primary)',
        icon: <Code2 className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-primary)' }} />,
      };
    case 'note':
      return {
        label: 'Note',
        color: 'var(--accent-success)',
        icon: <BookOpen className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-success)' }} />,
      };
    case 'mcq':
      return {
        label: 'MCQ',
        color: 'var(--accent-secondary)',
        icon: <ListChecks className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-secondary)' }} />,
      };
    case 'interview':
      return {
        label: 'Prep',
        color: 'var(--accent-secondary)',
        icon: <Briefcase className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-secondary)' }} />,
      };
    case 'tab':
    default:
      return {
        label: 'Section',
        color: 'var(--text-muted)',
        icon: <Compass className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-primary)' }} />,
      };
  }
}

interface HomeViewProps {
  profile: UserProfile;
  timetable: TimetableEntry[];
  labs: LabProgram[];
  notes: NoteItem[];
  interviews: InterviewItem[];
  files: FileRecord[];
  recentVisits: RecentVisitItem[];
  onNavigate: (tab: NavTab) => void;
  onOpenRecentVisit: (visit: RecentVisitItem) => void;
  onClearRecentVisits: () => void;
  onOpenReader: (item: ReaderItem, autoListen?: boolean) => void;
  onSwitchTheme: (themeId: ThemeId) => void;
  onLoadStarterPack: (batch: LabBatch) => Promise<void>;
  loadingStarter: boolean;
  readOnly?: boolean;
}

export function HomeView({
  profile,
  timetable,
  labs,
  notes,
  interviews,
  files,
  recentVisits,
  onNavigate,
  onOpenRecentVisit,
  onClearRecentVisits,
  onOpenReader,
  onSwitchTheme,
  onLoadStarterPack,
  loadingStarter,
  readOnly = false,
}: HomeViewProps) {
  const rank = useMemo(() => computeRank(profile.xp), [profile.xp]);
  const quests = useMemo(() => getDailyQuests(profile.dailyQuestDate), [profile.dailyQuestDate]);
  const todayDay = useMemo(() => getTodayDayOfWeek(), []);
  const todayClasses = useMemo(() => {
    const fromDb = timetable.filter((t) => t.day === todayDay);
    if (fromDb.length > 0) {
      return [...fromDb].sort((a, b) => a.startTime.localeCompare(b.startTime));
    }
    return buildSem6Timetable(SEM6_META.defaultBatch)
      .filter((t) => t.day === todayDay)
      .sort((a, b) => a.startTime.localeCompare(b.startTime))
      .map((t, i) => ({ ...t, id: `builtin_${i}`, ownerId: '' }));
  }, [timetable, todayDay]);

  // Build candidate pool for One-Bite 60-second preview & Surprise Me
  const readablePool = useMemo<ReaderItem[]>(() => {
    const fromNotes: ReaderItem[] = notes.map((n) => ({
      id: n.id,
      source: 'note',
      title: n.title,
      kicker: n.subject || 'Quick Note',
      text: n.content || n.answer || n.title,
      tags: n.tags,
    }));
    const fromInterviews: ReaderItem[] = interviews.map((i) => ({
      id: i.id,
      source: 'interview',
      title: i.title,
      kicker: `${i.category} · ${i.difficulty}`,
      text: i.approach || i.title,
      tags: i.tags,
      link: i.link || undefined,
    }));
    return [...fromNotes, ...fromInterviews];
  }, [notes, interviews]);

  const [biteOffset, setBiteOffset] = useState(0);
  const [selectedBatch, setSelectedBatch] = useState<LabBatch>(SEM6_META.defaultBatch);
  const featuredBite =
    readablePool.length > 0 ? readablePool[biteOffset % readablePool.length] : null;

  const nextLockedTheme = THEMES.find((t) => profile.xp < t.minXp) ?? null;
  const isEmpty =
    timetable.length === 0 &&
    labs.length === 0 &&
    notes.length === 0 &&
    interviews.length === 0 &&
    files.length === 0;

  const handleSurpriseMe = () => {
    if (readablePool.length === 0) {
      onNavigate('notes');
      return;
    }
    const pick = readablePool[Math.floor(Math.random() * readablePool.length)];
    onOpenReader(pick, false);
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {readOnly ? (
        <section className="comic-panel p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              {SEM6_META.title} · Shared Study Vault · Read-Only
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold leading-none text-balance">
              {profile.displayName ? `${profile.displayName}'s Vault` : 'Shared Study Vault'}
            </h2>
          </div>
          <p className="text-xs sm:text-sm font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
            {labs.length} Labs · {notes.length} Notes · {files.length} Files
          </p>
        </section>
      ) : (
        /* BOSS-BAR: Full-width XP Progress & Rank */
        <section className="comic-panel p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                {SEM6_META.title} · Batch {SEM6_META.defaultBatch} · {SEM6_META.homeRoom} · Advisor: {SEM6_META.advisor}
              </p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold leading-none text-balance">
                Level {rank.level} · {rank.title}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-sm font-mono tabular-nums">
              <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: profile.streakCount > 0 ? 'var(--accent-warn)' : 'var(--text-muted)' }}>
                <Flame
                  className={`w-4 h-4 ${profile.streakCount > 0 ? 'flame-pulse' : ''}`}
                  style={{ fill: profile.streakCount > 0 ? 'currentColor' : 'none' }}
                />
                {profile.streakCount} day streak
              </span>
              <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
              <span className="font-semibold" style={{ color: 'var(--accent-success)' }}>
                {profile.xp} / {rank.nextXp} XP
              </span>
            </div>
          </div>

          {/* Segmented Boss Meter */}
          <div
            className="h-6 rounded-lg border-2 overflow-hidden relative"
            style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-recessed)' }}
            role="progressbar"
            aria-valuenow={rank.progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="XP progress to next level"
          >
            <div
              className="h-full boss-bar-fill"
              style={{
                width: `${Math.max(4, rank.progressPct)}%`,
                backgroundColor: 'var(--accent-primary)',
              }}
            />
            <span
              className="absolute inset-0 flex items-center justify-center text-xs font-mono font-bold tabular-nums mix-blend-difference text-white"
            >
              {rank.progressPct}% to Level {rank.level + 1}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs" style={{ color: 'var(--text-muted)' }}>
            <span>
              {nextLockedTheme
                ? `${nextLockedTheme.minXp - profile.xp} XP away from unlocking ${nextLockedTheme.name} (Stage ${nextLockedTheme.levelRequired})`
                : 'All 6 Semester 6 themes unlocked!'}
            </span>
            <span className="font-mono tabular-nums">+{profile.dailyXpEarned} XP earned today</span>
          </div>
        </section>
      )}

      {/* Recently Visited Quick-Jump Strip */}
      <section className="comic-panel p-5 sm:p-6 space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Clock className="w-5 h-5" style={{ color: 'var(--accent-primary)' }} />
            <h3 className="font-display text-2xl font-bold">Recently Visited</h3>
          </div>
          {recentVisits.length > 0 && (
            <button
              type="button"
              onClick={onClearRecentVisits}
              className="inline-flex items-center gap-1 text-xs font-semibold hover:opacity-75 cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
              title="Clear recent history"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
        </div>

        {recentVisits.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Nothing visited yet. Open any folder, file, note, lab program, MCQ deck, or section and it will stay pinned here for instant access.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {recentVisits.slice(0, 8).map((visit) => {
              const meta = recentKindMeta(visit.kind);
              return (
                <button
                  key={`${visit.kind}:${visit.itemId}`}
                  type="button"
                  onClick={() => onOpenRecentVisit(visit)}
                  className="comic-panel-sm comic-card-interactive p-3.5 text-left space-y-1.5 cursor-pointer"
                  style={{ backgroundColor: 'var(--bg-recessed)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-wider" style={{ color: meta.color }}>
                      {meta.icon}
                      {meta.label}
                    </span>
                    <span className="text-[10px] font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {formatRelativeVisitTime(visit.visitedAt)}
                    </span>
                  </div>
                  <p className="font-display font-bold text-base leading-snug truncate" title={visit.title}>
                    {visit.title}
                  </p>
                  <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }} title={visit.subtitle}>
                    {visit.subtitle}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Optional One-Click Sem VI Section B Pack when Inventory is Empty */}
      {!readOnly && isEmpty && !profile.starterPackLoaded && (
        <section
          className="comic-panel p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
          style={{ backgroundColor: 'var(--bg-surface)' }}
        >
          <div className="space-y-1.5 max-w-xl">
            <h3 className="font-display text-2xl font-bold">Load Your Sem VI · Sec B Pack</h3>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              Imports your exact 28-slot weekly timetable (with Space Technologies, Cloud Computing & BDA — IoT Lab skipped), 2 starter CD/ML lab programs, and 5 flashcard notes across your subjects. Pick your lab batch:
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="flex items-center gap-1">
              {(['B1', 'B2', 'Both'] as LabBatch[]).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setSelectedBatch(b)}
                  className={`comic-btn px-3 py-2 text-xs ${selectedBatch === b ? 'comic-btn-primary' : 'comic-btn-secondary'}`}
                >
                  {b}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void onLoadStarterPack(selectedBatch)}
              disabled={loadingStarter}
              className="comic-btn comic-btn-primary px-5 py-2.5 text-sm shrink-0"
            >
              <Rocket className="w-4 h-4" />
              {loadingStarter ? 'Loading...' : 'Load Sem 6 Pack'}
            </button>
          </div>
        </section>
      )}

      {/* Primary 2-Column Split: One-Bite 60s Preview + Surprise Me | Daily Quests */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className={`comic-panel p-5 sm:p-6 ${readOnly ? 'lg:col-span-12' : 'lg:col-span-7'} flex flex-col justify-between gap-5`}>
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                <span>One-Bite Card</span>
                {featuredBite && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{estimateReadTimeLabel(featuredBite.text)}</span>
                  </>
                )}
              </div>
              {readablePool.length > 1 && (
                <button
                  type="button"
                  onClick={() => setBiteOffset((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold hover:underline cursor-pointer"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Next Bite
                </button>
              )}
            </div>

            {featuredBite ? (
              <>
                <h3 className="font-display text-2xl sm:text-3xl font-bold leading-tight text-balance">
                  {featuredBite.title}
                </h3>
                <p
                  className="p-4 rounded-xl border-2 text-[15px] leading-relaxed"
                  style={{
                    borderColor: 'var(--ink)',
                    backgroundColor: 'var(--bg-recessed)',
                    color: 'var(--text-main)',
                  }}
                >
                  {buildOneBitePreview(featuredBite.text, 210)}
                </p>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {featuredBite.kicker}
                  {featuredBite.tags.length > 0 ? ` · ${featuredBite.tags.slice(0, 3).map((t) => `#${t}`).join(' ')}` : ''}
                </p>
              </>
            ) : (
              <div className="py-4 space-y-2">
                <h3 className="font-display text-2xl font-bold">
                  {readOnly ? 'No Reading Cards Shared Yet' : 'Ready for Your First Bite'}
                </h3>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {readOnly
                    ? 'Browse Timetable, Labs, MCQs, or Files from the sidebar to explore this shared vault.'
                    : 'Add a note, upload a `.txt` or `.md` file, or load the Starter Pack—your 60-second reading preview will spotlight right here whenever you open ArcadeVault.'}
                </p>
              </div>
            )}
          </div>

          {(featuredBite || !readOnly) && (
            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              {featuredBite ? (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenReader(featuredBite, false)}
                    className="comic-btn comic-btn-primary px-4 py-2.5 text-sm"
                  >
                    <BookOpen className="w-4 h-4" />
                    Read Card
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenReader(featuredBite, true)}
                    className="comic-btn comic-btn-secondary px-4 py-2.5 text-sm"
                  >
                    <Play className="w-4 h-4" />
                    Listen
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate('notes')}
                  className="comic-btn comic-btn-primary px-4 py-2.5 text-sm"
                >
                  <BookOpen className="w-4 h-4" />
                  Add First Note
                </button>
              )}
              {(readablePool.length > 0 || !readOnly) && (
                <button
                  type="button"
                  onClick={handleSurpriseMe}
                  className="comic-btn comic-btn-secondary px-4 py-2.5 text-sm"
                  style={{ color: 'var(--accent-secondary)' }}
                >
                  <Dice5 className="w-4 h-4" />
                  Surprise Me
                </button>
              )}
            </div>
          )}
        </section>

        {/* Daily Quests */}
        {!readOnly && (
          <section className="comic-panel p-5 sm:p-6 lg:col-span-5 flex flex-col justify-between gap-4">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-2xl font-bold">Daily Quests</h3>
                <span className="text-xs font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {profile.completedQuestIds.filter((id) => quests.some((q) => q.id === id)).length}/{quests.length} done
                </span>
              </div>

              <div className="divide-y-2" style={{ borderColor: 'var(--border-color)' }}>
                {quests.map((q) => {
                  const done = profile.completedQuestIds.includes(q.id);
                  return (
                    <div key={q.id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <CheckCircle2
                          className="w-4 h-4 mt-0.5 shrink-0"
                          style={{ color: done ? 'var(--accent-success)' : 'var(--text-muted)' }}
                        />
                        <div className="min-w-0">
                          <p
                            className={`text-sm font-semibold ${done ? 'line-through opacity-70' : ''}`}
                          >
                            {q.title}
                          </p>
                          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                            {done ? 'Cleared today' : q.hint}
                          </p>
                        </div>
                      </div>
                      <span
                        className="font-mono text-xs font-semibold tabular-nums shrink-0"
                        style={{ color: done ? 'var(--accent-success)' : 'var(--accent-warn)' }}
                      >
                        +{q.rewardXp} XP
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        )}
      </div>

      {/* Second Row: Inventory Counts Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <button type="button" onClick={() => onNavigate('labs')} className="comic-panel-sm comic-card-interactive p-4 text-left space-y-1 cursor-pointer">
          <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            <span>Lab Vault</span>
            <Code2 className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
          </div>
          <p className="font-mono text-2xl font-bold tabular-nums">{labs.length}</p>
        </button>
        <button type="button" onClick={() => onNavigate('notes')} className="comic-panel-sm comic-card-interactive p-4 text-left space-y-1 cursor-pointer">
          <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            <span>Notes & Cards</span>
            <BookOpen className="w-4 h-4" style={{ color: 'var(--accent-success)' }} />
          </div>
          <p className="font-mono text-2xl font-bold tabular-nums">{notes.length}</p>
        </button>
        <button type="button" onClick={() => onNavigate('files')} className="comic-panel-sm comic-card-interactive p-4 text-left space-y-1 cursor-pointer">
          <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            <span>Files & Papers</span>
            <FileUp className="w-4 h-4" style={{ color: 'var(--accent-warn)' }} />
          </div>
          <p className="font-mono text-2xl font-bold tabular-nums">{files.length}</p>
        </button>
        <button type="button" onClick={() => onNavigate('timetable')} className="comic-panel-sm comic-card-interactive p-4 text-left space-y-1 cursor-pointer">
          <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            <span>Today ({todayDay})</span>
            <Calendar className="w-4 h-4" style={{ color: 'var(--accent-secondary)' }} />
          </div>
          <p className="font-mono text-2xl font-bold tabular-nums">{todayClasses.length} classes</p>
        </button>
      </section>

      {/* Third Row: Today's Schedule + Unlockable Themes */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className={`comic-panel p-5 sm:p-6 ${readOnly ? 'lg:col-span-12' : 'lg:col-span-6'} space-y-4`}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-2xl font-bold">Up Next · {todayDay}</h3>
            <button
              type="button"
              onClick={() => onNavigate('timetable')}
              className="text-xs font-semibold hover:underline cursor-pointer"
              style={{ color: 'var(--accent-primary)' }}
            >
              Full Grid
            </button>
          </div>
          {todayClasses.length === 0 ? (
            <p className="text-sm leading-relaxed py-3" style={{ color: 'var(--text-muted)' }}>
              {readOnly
                ? `No classes scheduled for ${todayDay}.`
                : `No classes scheduled for ${todayDay}. Open Timetable to add your weekly lectures and labs.`}
            </p>
          ) : (
            <div className="divide-y-2" style={{ borderColor: 'var(--border-color)' }}>
              {todayClasses.slice(0, 4).map((slot) => (
                <div key={slot.id} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{slot.subject}</p>
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      {slot.kind} {slot.room ? `· ${slot.room}` : ''} {slot.instructor ? `· ${slot.instructor}` : ''}
                    </p>
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums shrink-0" style={{ color: 'var(--accent-primary)' }}>
                    {slot.startTime}–{slot.endTime}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {!readOnly && (
          <section className="comic-panel p-5 sm:p-6 lg:col-span-6 space-y-4">
            <div className="flex items-center gap-2">
              <Palette className="w-5 h-5" style={{ color: 'var(--accent-secondary)' }} />
              <h3 className="font-display text-2xl font-bold">Unlockable Themes</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {THEMES.map((theme) => {
                const unlocked = profile.xp >= theme.minXp;
                const active = profile.activeTheme === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    disabled={!unlocked}
                    onClick={() => onSwitchTheme(theme.id)}
                    className="p-3.5 rounded-xl border-2 text-left space-y-2 transition-transform cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                    style={{
                      borderColor: active ? 'var(--accent-primary)' : 'var(--ink)',
                      backgroundColor: active ? 'var(--bg-surface)' : 'var(--bg-recessed)',
                      boxShadow: active ? '3px 3px 0 0 var(--shadow-color)' : 'none',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        {theme.swatches.map((hex) => (
                          <span
                            key={hex}
                            className="w-3.5 h-3.5 rounded-sm border"
                            style={{ backgroundColor: hex, borderColor: 'var(--ink)' }}
                          />
                        ))}
                      </div>
                      {!unlocked ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          <Lock className="w-3 h-3" />
                          {theme.minXp} XP
                        </span>
                      ) : active ? (
                        <span className="text-[11px] font-semibold" style={{ color: 'var(--accent-primary)' }}>
                          Active
                        </span>
                      ) : null}
                    </div>
                    <div>
                      <p className="text-sm font-bold">{theme.name}</p>
                      <p className="text-xs leading-snug" style={{ color: 'var(--text-muted)' }}>
                        {theme.tagline}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
