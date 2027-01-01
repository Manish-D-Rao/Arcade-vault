export type ThemeId = 'arcade' | 'zine' | 'mint' | 'synth' | 'amber' | 'champion';
export type NavTab = 'home' | 'timetable' | 'labs' | 'notes' | 'mcqs' | 'interviews' | 'files' | 'fun' | 'campfire';

export type DayOfWeek = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat';
export type ClassKind = 'Lecture' | 'Lab' | 'Tutorial' | 'Study';
export type LabLanguage = 'C' | 'C++' | 'Java' | 'Python' | 'JavaScript' | 'SQL' | 'HTML/CSS';
export type LabStatus = 'Draft' | 'Tested' | 'Viva Ready';
export type InterviewCategory = 'DSA' | 'Core CS' | 'HR' | 'Projects';
export type InterviewDifficulty = 'Easy' | 'Medium' | 'Hard';
export type InterviewStatus = 'To Prep' | 'Practicing' | 'Confident';
export type FileKind = 'PDF' | 'Word' | 'Image' | 'Code' | 'Text' | 'Link';
export type FunKind = 'Meme Note' | 'Link' | 'Playlist' | 'Video' | 'Image';

export const DAYS: DayOfWeek[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const CLASS_KINDS: ClassKind[] = ['Lecture', 'Lab', 'Tutorial', 'Study'];
export const LAB_LANGUAGES: LabLanguage[] = ['C', 'C++', 'Java', 'Python', 'JavaScript', 'SQL', 'HTML/CSS'];
export const LAB_STATUSES: LabStatus[] = ['Draft', 'Tested', 'Viva Ready'];
export const INTERVIEW_CATEGORIES: InterviewCategory[] = ['DSA', 'Core CS', 'HR', 'Projects'];
export const INTERVIEW_DIFFICULTIES: InterviewDifficulty[] = ['Easy', 'Medium', 'Hard'];
export const INTERVIEW_STATUSES: InterviewStatus[] = ['To Prep', 'Practicing', 'Confident'];
export const FILE_KINDS: FileKind[] = ['PDF', 'Word', 'Image', 'Code', 'Text', 'Link'];
export const FUN_KINDS: FunKind[] = ['Meme Note', 'Link', 'Playlist', 'Video', 'Image'];

/** Exact bounds mirrored verbatim from firebase-blueprint.json & firestore.rules */
export const MAX_LEN = {
  id: 128,
  displayName: 100,
  subject: 80,
  timetableSubject: 120,
  room: 60,
  instructor: 80,
  title: 140,
  interviewTitle: 160,
  fileTitle: 160,
  fileName: 200,
  folderName: 80,
  mimeType: 120,
  experimentNo: 24,
  code: 40000,
  labNotes: 5000,
  noteContent: 20000,
  question: 600,
  answer: 2000,
  approach: 12000,
  fileNotes: 4000,
  funContent: 2000,
  url: 500,
  storageKey: 140,
  funTag: 40,
  tagItem: 32,
  maxTags: 8,
  maxQuestIds: 10,
  mcqSourceName: 200,
  mcqQuestionsJson: 450000,
  mcqMaxQuestions: 1000,
} as const;

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  tagline: string;
  minXp: number;
  levelRequired: number;
  swatches: [string, string, string];
}

export const THEMES: ThemeDefinition[] = [
  {
    id: 'arcade',
    name: 'Arcade Cabinet',
    tagline: 'Stage 1 · Kickoff — midnight navy, cyan & magenta',
    minXp: 0,
    levelRequired: 1,
    swatches: ['#0E111C', '#22D3EE', '#F472B6'],
  },
  {
    id: 'zine',
    name: 'Sunday Zine',
    tagline: 'Stage 2 · Quiz Arc — cream paper, cobalt & coral',
    minXp: 150,
    levelRequired: 2,
    swatches: ['#FDF6E3', '#2563EB', '#E11D48'],
  },
  {
    id: 'mint',
    name: 'Handheld Mint',
    tagline: 'Stage 3 · Midsem Boss — phosphor sage & forest ink',
    minXp: 400,
    levelRequired: 3,
    swatches: ['#D8E8CD', '#15803D', '#B45309'],
  },
  {
    id: 'synth',
    name: 'Synth Dusk',
    tagline: 'Stage 4 · Lab Viva — twilight plum, peach & teal',
    minXp: 700,
    levelRequired: 4,
    swatches: ['#18122B', '#FB923C', '#38BDF8'],
  },
  {
    id: 'amber',
    name: 'Amber CRT',
    tagline: 'Stage 5 · Project Crunch — retro espresso & phosphor gold',
    minXp: 1050,
    levelRequired: 5,
    swatches: ['#17120E', '#FBBF24', '#FB923C'],
  },
  {
    id: 'champion',
    name: 'Gold Cartridge',
    tagline: 'Stage 6 · Finals Cleared — victory gold, emerald & indigo',
    minXp: 1500,
    levelRequired: 6,
    swatches: ['#FFFBEB', '#EAB308', '#059669'],
  },
];

export interface RankInfo {
  level: number;
  title: string;
  minXp: number;
  nextXp: number;
  progressPct: number;
}

const RANK_THRESHOLDS = [
  { level: 1, minXp: 0, title: 'Sem 6 · Kickoff' },
  { level: 2, minXp: 150, title: 'Sem 6 · Quiz Arc' },
  { level: 3, minXp: 400, title: 'Sem 6 · Midsem Boss' },
  { level: 4, minXp: 700, title: 'Sem 6 · Lab Viva' },
  { level: 5, minXp: 1050, title: 'Sem 6 · Project Crunch' },
  { level: 6, minXp: 1500, title: 'Sem 6 · Finals Cleared' },
];

export function computeRank(xp: number): RankInfo {
  const safeXp = Math.max(0, Math.floor(xp));
  let current = RANK_THRESHOLDS[0];
  let next = RANK_THRESHOLDS[1];

  for (let i = 0; i < RANK_THRESHOLDS.length; i++) {
    if (safeXp >= RANK_THRESHOLDS[i].minXp) {
      current = RANK_THRESHOLDS[i];
      next = RANK_THRESHOLDS[i + 1] ?? {
        level: current.level + 1,
        minXp: current.minXp + 500,
        title: 'Prestige Scholar',
      };
    }
  }

  const span = Math.max(1, next.minXp - current.minXp);
  const progressPct = Math.min(100, Math.max(0, Math.round(((safeXp - current.minXp) / span) * 100)));

  return {
    level: current.level,
    title: current.title,
    minXp: current.minXp,
    nextXp: next.minXp,
    progressPct,
  };
}

export function getUnlockedThemes(xp: number): ThemeId[] {
  return THEMES.filter((t) => xp >= t.minXp).map((t) => t.id);
}

export interface UserProfile {
  ownerId: string;
  displayName: string;
  xp: number;
  level: number;
  streakCount: number;
  lastActiveDate: string;
  dailyQuestDate: string;
  completedQuestIds: string[];
  dailyXpEarned: number;
  activeTheme: ThemeId;
  bestSnakeScore: number;
  bestMemoryMoves: number;
  starterPackLoaded: boolean;
}

export interface TimetableEntry {
  id: string;
  ownerId: string;
  day: DayOfWeek;
  startTime: string;
  endTime: string;
  subject: string;
  room: string;
  instructor: string;
  kind: ClassKind;
}

export interface LabProgram {
  id: string;
  ownerId: string;
  title: string;
  subject: string;
  experimentNo: string;
  language: LabLanguage;
  code: string;
  notes: string;
  tags: string[];
  status: LabStatus;
}

export interface NoteItem {
  id: string;
  ownerId: string;
  title: string;
  subject: string;
  content: string;
  tags: string[];
  isFlashcard: boolean;
  question: string;
  answer: string;
  mastery: number;
  lastReviewedAt: string;
}

export interface InterviewItem {
  id: string;
  ownerId: string;
  title: string;
  category: InterviewCategory;
  difficulty: InterviewDifficulty;
  status: InterviewStatus;
  approach: string;
  link: string;
  tags: string[];
}

export interface FileFolder {
  id: string;
  ownerId: string;
  name: string;
  parentId: string;
}

export interface FileRecord {
  id: string;
  ownerId: string;
  title: string;
  fileName: string;
  mimeType: string;
  kind: FileKind;
  sizeBytes: number;
  subject: string;
  notes: string;
  tags: string[];
  externalUrl: string;
  storageKey: string;
  folderId?: string;
  chunkCount?: number;
  updatedAtMs?: number;
}

export interface FunItem {
  id: string;
  ownerId: string;
  title: string;
  kind: FunKind;
  content: string;
  url: string;
  storageKey: string;
  tag: string;
}

export interface DailyQuest {
  id: string;
  title: string;
  rewardXp: number;
  hint: string;
}

export function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayDayOfWeek(): DayOfWeek {
  const idx = new Date().getDay();
  const map: Record<number, DayOfWeek> = {
    0: 'Mon',
    1: 'Mon',
    2: 'Tue',
    3: 'Wed',
    4: 'Thu',
    5: 'Fri',
    6: 'Sat',
  };
  return map[idx] ?? 'Mon';
}

const QUEST_POOL: DailyQuest[] = [
  { id: 'q_read_one', title: 'Read or listen to 1 note card', rewardXp: 30, hint: 'Open any note or hit Surprise Me' },
  { id: 'q_flashcard', title: 'Complete a quick flashcard review', rewardXp: 35, hint: 'Tap Shuffle Quiz in Notes' },
  { id: 'q_lab_save', title: 'Log or format 1 lab program', rewardXp: 40, hint: 'Update a snippet in Lab Vault' },
  { id: 'q_interview', title: 'Advance 1 interview prep item', rewardXp: 40, hint: 'Add or update status in Interviews' },
  { id: 'q_upload', title: 'Drop 1 file, paper, or image', rewardXp: 30, hint: 'Add a resource in Files & Papers' },
  { id: 'q_snake', title: 'Score 5+ in Bug-Zap Snake', rewardXp: 25, hint: 'Quick brain break in Fun Corner' },
];

export function getDailyQuests(dateStr: string): DailyQuest[] {
  const seed = dateStr.split('-').reduce((acc, part) => acc + parseInt(part, 10), 0);
  const picks: DailyQuest[] = [];
  for (let i = 0; i < 3; i++) {
    picks.push(QUEST_POOL[(seed + i * 2) % QUEST_POOL.length]);
  }
  return picks;
}

export function isSafeHttpUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function clampTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of tags) {
    const t = raw.trim().slice(0, MAX_LEN.tagItem);
    if (t && !seen.has(t.toLowerCase())) {
      seen.add(t.toLowerCase());
      cleaned.push(t);
    }
    if (cleaned.length >= MAX_LEN.maxTags) break;
  }
  return cleaned;
}

export interface XpToast {
  id: number;
  message: string;
  xp?: number;
  accent?: 'primary' | 'success' | 'secondary' | 'warn';
}

export type RecentVisitKind = 'file' | 'folder' | 'note' | 'lab' | 'interview' | 'mcq' | 'tab';

export interface RecentVisitItem {
  kind: RecentVisitKind;
  itemId: string;
  title: string;
  subtitle: string;
  tab: NavTab;
  visitedAt: number;
}

export interface ReaderItem {
  id: string;
  source: 'note' | 'interview';
  title: string;
  kicker: string;
  text: string;
  tags: string[];
  link?: string;
}

export interface McqQuestion {
  id: number;
  question: string;
  options: string[];
  answerIndex: number | null;
  explanation: string;
}

export interface McqDeckMeta {
  id: string;
  ownerId: string;
  title: string;
  subject: string;
  sourceName: string;
  totalCount: number;
  answeredCount: number;
  lastPracticeScore: number;
  lastPracticeTotal: number;
  driveFileId?: string;
}

export interface McqDeckJson {
  title: string;
  subject: string;
  questions: McqQuestion[];
}

