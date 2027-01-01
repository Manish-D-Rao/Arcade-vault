import firebaseConfig from '../../firebase-applet-config.json';
import { getApiUrl } from './apiConfig';
import { doc, getDoc } from 'firebase/firestore';
import { loadAllInventory as loadLegacyFirestoreInventory, loadMcqDeckQuestions as loadLegacyMcqQuestions } from './db';
import { connectGoogleDrive, db, getDriveAccessToken } from './firebase';
import {
  deleteDriveFile,
  DriveAuthError,
  findDriveFileInVaultFolder,
  readDriveJsonFile,
  writeDriveJsonFile,
} from './googleDrive';
import {
  clampTags,
  computeRank,
  getTodayDateString,
  isSafeHttpUrl,
  MAX_LEN,
  type ClassKind,
  type DayOfWeek,
  type FileFolder,
  type FileKind,
  type FileRecord,
  type FunItem,
  type FunKind,
  type InterviewCategory,
  type InterviewDifficulty,
  type InterviewItem,
  type InterviewStatus,
  type LabLanguage,
  type LabProgram,
  type LabStatus,
  type McqDeckMeta,
  type McqQuestion,
  type NoteItem,
  type ThemeId,
  type TimetableEntry,
  type UserProfile,
} from '../types';

const VAULT_DB_FILE_NAME = 'arcadevault-data.json';

function mcqDeckFileName(deckId: string): string {
  return `arcadevault-mcq-${deckId}.json`;
}

export interface VaultDatabaseState {
  version: number;
  ownerId: string;
  profile: UserProfile;
  timetable: TimetableEntry[];
  labs: LabProgram[];
  notes: NoteItem[];
  interviews: InterviewItem[];
  files: FileRecord[];
  fileFolders: FileFolder[];
  funItems: FunItem[];
  mcqDecks: McqDeckMeta[];
}

function sanitizeStr(val: string, max: number): string {
  return val.trim().slice(0, max);
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

function isValidId(id: string): boolean {
  return id.length > 0 && id.length <= MAX_LEN.id && /^[a-zA-Z0-9_-]+$/.test(id);
}

function computeNextStreak(lastDate: string, currentStreak: number, today: string): number {
  if (lastDate === today) return Math.max(1, currentStreak);
  const lastMs = Date.parse(`${lastDate}T00:00:00Z`);
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(lastMs) || !Number.isFinite(todayMs)) return 1;
  const diffDays = Math.round((todayMs - lastMs) / 86400000);
  if (diffDays === 1) return Math.max(1, currentStreak) + 1;
  return 1;
}

function makeDefaultProfile(uid: string, displayName: string): UserProfile {
  const today = getTodayDateString();
  return {
    ownerId: uid,
    displayName: sanitizeStr(displayName || 'Player One', MAX_LEN.displayName) || 'Player One',
    xp: 0,
    level: 1,
    streakCount: 1,
    lastActiveDate: today,
    dailyQuestDate: today,
    completedQuestIds: [],
    dailyXpEarned: 0,
    activeTheme: 'arcade',
    bestSnakeScore: 0,
    bestMemoryMoves: 0,
    starterPackLoaded: false,
  };
}

let cachedUid = '';
let cachedVaultFileId: string | null = null;
let cachedVaultState: VaultDatabaseState | null = null;
let writeQueue: Promise<unknown> = Promise.resolve();

export function resetDriveVaultCache(): void {
  cachedUid = '';
  cachedVaultFileId = null;
  cachedVaultState = null;
}

export function getVaultDriveFileId(): string | null {
  return cachedVaultFileId;
}

export async function ensureVaultDriveFileId(uid: string): Promise<string | null> {
  if (cachedVaultFileId) return cachedVaultFileId;
  const token = getDriveAccessToken();
  if (!token) return null;
  const found = await findDriveFileInVaultFolder(token, VAULT_DB_FILE_NAME);
  if (found) {
    cachedVaultFileId = found;
    return found;
  }
  const loaded = await loadDriveVault(uid, 'Player One', token);
  void loaded;
  return cachedVaultFileId;
}

async function tryDirectDriveApiFetch<T>(
  cleanedId: string,
  apiKey: string
): Promise<{ ok: true; data: T } | { ok: false; fatal: boolean; error: string }> {
  try {
    const directRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanedId)}?alt=media&key=${encodeURIComponent(apiKey)}`,
      { cache: 'no-store' }
    );
    if (directRes.ok) {
      const contentType = (directRes.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html')) {
        return {
          ok: false,
          fatal: true,
          error:
            'This ArcadeVault folder is not public yet. Ask the owner to set their ArcadeVault folder in Google Drive to "Anyone with the link (Viewer)".',
        };
      }
      return { ok: true, data: (await directRes.json()) as T };
    }
    if (directRes.status === 404) {
      return {
        ok: false,
        fatal: true,
        error: 'Shared vault file was not found in Google Drive.',
      };
    }
    if (directRes.status === 401 || directRes.status === 403) {
      const errBody = (await directRes.json().catch(() => null)) as {
        error?: { message?: string; errors?: Array<{ reason?: string }> };
      } | null;
      const reason = errBody?.error?.errors?.[0]?.reason || '';
      const msg = errBody?.error?.message || '';
      const isConfigBlock =
        reason === 'accessNotConfigured' ||
        reason === 'keyInvalid' ||
        /api[_ ]key|blocked|disabled/i.test(msg);
      if (isConfigBlock) {
        return {
          ok: false,
          fatal: false,
          error:
            'Google Drive API is not enabled on this app’s browser key yet. Enable Google Drive API in Google Cloud Console for project zealous-notch-s4flp, or publish the app server.',
        };
      }
      return {
        ok: false,
        fatal: true,
        error:
          'This ArcadeVault folder is not public yet. Ask the owner to set their ArcadeVault folder in Google Drive to "Anyone with the link (Viewer)".',
      };
    }
    return { ok: false, fatal: false, error: `Could not load shared Drive vault (HTTP ${directRes.status}).` };
  } catch {
    return { ok: false, fatal: false, error: 'Could not reach Google Drive right now. Check your connection and try again.' };
  }
}

async function fetchPublicDrivePayload<T>(driveFileId: string): Promise<T> {
  const cleanedId = driveFileId.trim();
  if (!/^[a-zA-Z0-9_-]{10,120}$/.test(cleanedId)) {
    throw new Error('Invalid shared Google Drive file ID in link.');
  }

  // If a dedicated Drive API key is explicitly provided, try direct CORS fetch first
  const explicitDriveKey = (import.meta.env.VITE_DRIVE_API_KEY as string | undefined)?.trim();
  if (explicitDriveKey) {
    const direct = await tryDirectDriveApiFetch<T>(cleanedId, explicitDriveKey);
    if (direct.ok) return direct.data;
    if (direct.fatal) throw new Error(direct.error);
  }

  // Try backend proxy endpoint (/api/drive/public/:fileId)
  const endpoint = getApiUrl(`/api/drive/public/${encodeURIComponent(cleanedId)}`);
  let proxyError: string | null = null;
  try {
    const res = await fetch(endpoint, { cache: 'no-store' });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const isJson = contentType.includes('application/json');
    let data: unknown = null;
    if (isJson) {
      try {
        data = await res.json();
      } catch {
        data = null;
      }
    }

    if (res.ok && isJson && data !== null) {
      return data as T;
    }

    if (res.ok === false && data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string') {
      // Genuine response from our live Express server (e.g., 403 Restricted, 404 Not Found in Drive)
      throw new Error((data as { error: string }).error);
    }

    proxyError =
      res.status === 404
        ? 'The shared vault server endpoint is not live yet.'
        : 'Could not reach the shared vault server endpoint.';
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('not public yet') ||
        err.message.includes('still Restricted') ||
        err.message.includes('not found in Google Drive') ||
        err.message.includes('Invalid shared Google Drive') ||
        err.message.includes('did not return valid vault JSON'))
    ) {
      throw err;
    }
    proxyError = 'Could not reach the shared vault server endpoint.';
  }

  // Fallback for static hosts (e.g. GitHub Pages): direct Google Drive API read using the bundled browser key
  const bundledKey = typeof firebaseConfig?.apiKey === 'string' ? firebaseConfig.apiKey.trim() : '';
  if (bundledKey && bundledKey !== explicitDriveKey) {
    const fallback = await tryDirectDriveApiFetch<T>(cleanedId, bundledKey);
    if (fallback.ok) return fallback.data;
    if (fallback.fatal) throw new Error(fallback.error);
    throw new Error(fallback.error);
  }

  throw new Error(
    proxyError || 'Could not load this shared vault right now. Please try again in a moment.'
  );
}

export async function loadPublicDriveVault(driveFileId: string): Promise<VaultDatabaseState> {
  const raw = await fetchPublicDrivePayload<Partial<VaultDatabaseState>>(driveFileId);
  if (!raw || typeof raw !== 'object') {
    throw new Error('Shared Drive vault returned empty data.');
  }
  const uid = typeof raw.ownerId === 'string' && raw.ownerId ? raw.ownerId : 'shared_owner';
  const displayName = raw.profile?.displayName || 'Shared Vault Owner';
  const state = normalizeVaultState(raw, uid, displayName);
  const today = getTodayDateString();
  return {
    ...state,
    profile: {
      ownerId: uid,
      displayName,
      xp: 0,
      level: 1,
      streakCount: 0,
      lastActiveDate: today,
      dailyQuestDate: today,
      completedQuestIds: [],
      dailyXpEarned: 0,
      activeTheme: 'arcade',
      bestSnakeScore: 0,
      bestMemoryMoves: 0,
      starterPackLoaded: true,
    },
    notes: state.notes.map((n) => ({ ...n, mastery: 0, lastReviewedAt: '' })),
    mcqDecks: state.mcqDecks.map((d) => ({ ...d, lastPracticeScore: -1, lastPracticeTotal: 0 })),
  };
}

export async function loadPublicDriveMcqQuestions(driveFileId: string): Promise<McqQuestion[]> {
  const raw = await fetchPublicDrivePayload<unknown>(driveFileId);
  return Array.isArray(raw) ? (raw as McqQuestion[]) : [];
}

async function requireToken(): Promise<string> {
  const token = getDriveAccessToken();
  if (token) return token;
  return connectGoogleDrive();
}

function normalizeVaultState(raw: Partial<VaultDatabaseState>, uid: string, displayName: string): VaultDatabaseState {
  const fallbackProfile = makeDefaultProfile(uid, displayName);
  const p = raw.profile;
  const profile: UserProfile = p
    ? {
        ownerId: uid,
        displayName: p.displayName || fallbackProfile.displayName,
        xp: typeof p.xp === 'number' ? p.xp : 0,
        level: typeof p.level === 'number' ? p.level : 1,
        streakCount: typeof p.streakCount === 'number' ? p.streakCount : 1,
        lastActiveDate: p.lastActiveDate || fallbackProfile.lastActiveDate,
        dailyQuestDate: p.dailyQuestDate || fallbackProfile.dailyQuestDate,
        completedQuestIds: Array.isArray(p.completedQuestIds) ? p.completedQuestIds : [],
        dailyXpEarned: typeof p.dailyXpEarned === 'number' ? p.dailyXpEarned : 0,
        activeTheme: p.activeTheme || 'arcade',
        bestSnakeScore: typeof p.bestSnakeScore === 'number' ? p.bestSnakeScore : 0,
        bestMemoryMoves: typeof p.bestMemoryMoves === 'number' ? p.bestMemoryMoves : 0,
        starterPackLoaded: Boolean(p.starterPackLoaded),
      }
    : fallbackProfile;

  return {
    version: 1,
    ownerId: uid,
    profile,
    timetable: Array.isArray(raw.timetable) ? raw.timetable : [],
    labs: Array.isArray(raw.labs) ? raw.labs : [],
    notes: Array.isArray(raw.notes) ? raw.notes : [],
    interviews: Array.isArray(raw.interviews) ? raw.interviews : [],
    files: Array.isArray(raw.files) ? raw.files : [],
    fileFolders: Array.isArray(raw.fileFolders) ? raw.fileFolders : [],
    funItems: Array.isArray(raw.funItems) ? raw.funItems : [],
    mcqDecks: Array.isArray(raw.mcqDecks) ? raw.mcqDecks : [],
  };
}

async function persistVaultState(accessToken: string, nextState: VaultDatabaseState): Promise<void> {
  cachedVaultFileId = await writeDriveJsonFile(
    accessToken,
    VAULT_DB_FILE_NAME,
    cachedVaultFileId,
    nextState
  );
  cachedVaultState = nextState;
}

function enqueueVaultMutation<T>(
  uid: string,
  mutator: (draft: VaultDatabaseState) => Promise<T> | T
): Promise<T> {
  const run = async (): Promise<T> => {
    const token = getDriveAccessToken();
    if (!token) {
      throw new DriveAuthError('Google Drive session expired. Tap "Connect Google Drive" to save changes.');
    }

    if (!cachedVaultState || cachedUid !== uid) {
      await loadDriveVault(uid, 'Player One', token);
    }
    const base = cachedVaultState;
    if (!base) {
      throw new Error('Vault state is not loaded yet.');
    }

    // Clone shallow top-level lists cleanly for rollback safety
    const draft: VaultDatabaseState = {
      ...base,
      profile: { ...base.profile },
      timetable: [...base.timetable],
      labs: [...base.labs],
      notes: [...base.notes],
      interviews: [...base.interviews],
      files: [...base.files],
      fileFolders: [...base.fileFolders],
      funItems: [...base.funItems],
      mcqDecks: [...base.mcqDecks],
    };

    const result = await mutator(draft);
    await persistVaultState(token, draft);
    return result;
  };

  const queued = writeQueue.then(run, run);
  writeQueue = queued.catch(() => undefined);
  return queued;
}

async function tryOneTimeLegacyFirestoreRead(
  uid: string,
  displayName: string,
  accessToken: string
): Promise<{ state: VaultDatabaseState; migrated: boolean }> {
  const emptyState: VaultDatabaseState = {
    version: 1,
    ownerId: uid,
    profile: makeDefaultProfile(uid, displayName),
    timetable: [],
    labs: [],
    notes: [],
    interviews: [],
    files: [],
    fileFolders: [],
    funItems: [],
    mcqDecks: [],
  };

  try {
    const [profSnap, inv] = await Promise.all([
      getDoc(doc(db, 'users', uid)).catch(() => null),
      loadLegacyFirestoreInventory(uid),
    ]);
    const profData = profSnap?.exists() ? (profSnap.data() as UserProfile) : null;
    const hasData =
      Boolean(profData) ||
      inv.timetable.length > 0 ||
      inv.labs.length > 0 ||
      inv.notes.length > 0 ||
      inv.interviews.length > 0 ||
      inv.files.length > 0 ||
      inv.fileFolders.length > 0 ||
      inv.funItems.length > 0 ||
      inv.mcqDecks.length > 0;

    if (!hasData) {
      return { state: emptyState, migrated: false };
    }

    // Best-effort read of any existing MCQ deck question payloads
    for (const deck of inv.mcqDecks) {
      try {
        const qs = await loadLegacyMcqQuestions(uid, deck.id);
        if (qs.length > 0) {
          deck.driveFileId = await writeDriveJsonFile(accessToken, mcqDeckFileName(deck.id), null, qs);
        }
      } catch {
        // skip if unreadable
      }
    }

    return {
      state: normalizeVaultState(
        {
          version: 1,
          ownerId: uid,
          profile: profData ?? emptyState.profile,
          timetable: inv.timetable,
          labs: inv.labs,
          notes: inv.notes,
          interviews: inv.interviews,
          files: inv.files,
          fileFolders: inv.fileFolders,
          funItems: inv.funItems,
          mcqDecks: inv.mcqDecks,
        },
        uid,
        displayName
      ),
      migrated: true,
    };
  } catch {
    return { state: emptyState, migrated: false };
  }
}

export async function loadDriveVault(
  uid: string,
  displayName: string,
  explicitToken?: string
): Promise<{ state: VaultDatabaseState; migrated: boolean }> {
  const token = explicitToken ?? (await requireToken());
  const fileId = await findDriveFileInVaultFolder(token, VAULT_DB_FILE_NAME);

  let state: VaultDatabaseState;
  let migrated = false;

  if (fileId) {
    const raw = await readDriveJsonFile<Partial<VaultDatabaseState>>(token, fileId);
    state = normalizeVaultState(raw, uid, displayName);
    cachedUid = uid;
    cachedVaultFileId = fileId;
    cachedVaultState = state;

    const today = getTodayDateString();
    const p = state.profile;
    if (p.dailyQuestDate !== today || p.lastActiveDate !== today) {
      const nextStreak = computeNextStreak(p.lastActiveDate, p.streakCount, today);
      const nextCompleted = p.dailyQuestDate === today ? p.completedQuestIds.slice(0, MAX_LEN.maxQuestIds) : [];
      const nextDailyXp = p.dailyQuestDate === today ? p.dailyXpEarned : 0;
      state = {
        ...state,
        profile: {
          ...p,
          lastActiveDate: today,
          dailyQuestDate: today,
          streakCount: nextStreak,
          completedQuestIds: nextCompleted,
          dailyXpEarned: nextDailyXp,
        },
      };
      await persistVaultState(token, state);
    }
  } else {
    const migration = await tryOneTimeLegacyFirestoreRead(uid, displayName, token);
    state = migration.state;
    migrated = migration.migrated;
    cachedUid = uid;
    cachedVaultFileId = null;
    await persistVaultState(token, state);
  }

  return { state, migrated };
}

export async function refreshDriveFilesAndFolders(
  uid: string
): Promise<{ files: FileRecord[]; fileFolders: FileFolder[] }> {
  const token = await requireToken();
  const fileId = await findDriveFileInVaultFolder(token, VAULT_DB_FILE_NAME);
  if (!fileId) {
    return {
      files: cachedVaultState?.files ?? [],
      fileFolders: cachedVaultState?.fileFolders ?? [],
    };
  }
  const raw = await readDriveJsonFile<Partial<VaultDatabaseState>>(token, fileId);
  const state = normalizeVaultState(raw, uid, cachedVaultState?.profile.displayName || 'Player One');
  cachedUid = uid;
  cachedVaultFileId = fileId;
  cachedVaultState = state;
  return {
    files: [...state.files].sort((a, b) => (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0)),
    fileFolders: [...state.fileFolders].sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export async function driveUpdateProfileProgress(
  uid: string,
  patch: Partial<
    Pick<
      UserProfile,
      'xp' | 'level' | 'dailyXpEarned' | 'completedQuestIds' | 'activeTheme' | 'bestSnakeScore' | 'bestMemoryMoves' | 'starterPackLoaded'
    >
  >
): Promise<void> {
  await enqueueVaultMutation(uid, (draft) => {
    const p = { ...draft.profile };
    if (patch.xp !== undefined) p.xp = Math.max(0, Math.floor(patch.xp));
    if (patch.level !== undefined) p.level = Math.max(1, Math.floor(patch.level));
    if (patch.dailyXpEarned !== undefined) p.dailyXpEarned = Math.max(0, Math.floor(patch.dailyXpEarned));
    if (patch.completedQuestIds !== undefined) {
      p.completedQuestIds = patch.completedQuestIds.slice(0, MAX_LEN.maxQuestIds);
    }
    if (patch.activeTheme !== undefined) p.activeTheme = patch.activeTheme as ThemeId;
    if (patch.bestSnakeScore !== undefined) p.bestSnakeScore = Math.max(0, Math.floor(patch.bestSnakeScore));
    if (patch.bestMemoryMoves !== undefined) p.bestMemoryMoves = Math.max(0, Math.floor(patch.bestMemoryMoves));
    if (patch.starterPackLoaded !== undefined) p.starterPackLoaded = patch.starterPackLoaded;
    draft.profile = p;
  });
}

/* ---------- Timetable ---------- */

export async function driveSaveTimetableEntry(
  uid: string,
  input: {
    id?: string;
    day: DayOfWeek;
    startTime: string;
    endTime: string;
    subject: string;
    room: string;
    instructor: string;
    kind: ClassKind;
  }
): Promise<TimetableEntry> {
  const id = input.id && isValidId(input.id) ? input.id : makeDocId('tt');
  const clean: TimetableEntry = {
    id,
    ownerId: uid,
    day: input.day,
    startTime: /^\d{2}:\d{2}$/.test(input.startTime) ? input.startTime : '09:00',
    endTime: /^\d{2}:\d{2}$/.test(input.endTime) ? input.endTime : '10:00',
    subject: sanitizeStr(input.subject, MAX_LEN.timetableSubject) || 'Untitled Class',
    room: sanitizeStr(input.room, MAX_LEN.room),
    instructor: sanitizeStr(input.instructor, MAX_LEN.instructor),
    kind: input.kind,
  };
  await enqueueVaultMutation(uid, (draft) => {
    draft.timetable = input.id
      ? draft.timetable.map((t) => (t.id === id ? clean : t))
      : [clean, ...draft.timetable];
  });
  return clean;
}

export async function driveDeleteTimetableEntry(uid: string, id: string): Promise<void> {
  await enqueueVaultMutation(uid, (draft) => {
    draft.timetable = draft.timetable.filter((t) => t.id !== id);
  });
}

/* ---------- Labs ---------- */

export async function driveSaveLabProgram(
  uid: string,
  input: {
    id?: string;
    title: string;
    subject: string;
    experimentNo: string;
    language: LabLanguage;
    code: string;
    notes: string;
    tags: string[];
    status: LabStatus;
  }
): Promise<LabProgram> {
  const id = input.id && isValidId(input.id) ? input.id : makeDocId('lab');
  const clean: LabProgram = {
    id,
    ownerId: uid,
    title: sanitizeStr(input.title, MAX_LEN.title) || 'Untitled Lab',
    subject: sanitizeStr(input.subject, MAX_LEN.subject),
    experimentNo: sanitizeStr(input.experimentNo, MAX_LEN.experimentNo),
    language: input.language,
    code: input.code.slice(0, MAX_LEN.code),
    notes: input.notes.slice(0, MAX_LEN.labNotes),
    tags: clampTags(input.tags),
    status: input.status,
  };
  await enqueueVaultMutation(uid, (draft) => {
    draft.labs = input.id
      ? draft.labs.map((l) => (l.id === id ? clean : l))
      : [clean, ...draft.labs];
  });
  return clean;
}

export async function driveDeleteLabProgram(uid: string, id: string): Promise<void> {
  await enqueueVaultMutation(uid, (draft) => {
    draft.labs = draft.labs.filter((l) => l.id !== id);
  });
}

/* ---------- Notes & Flashcards ---------- */

export async function driveSaveNoteItem(
  uid: string,
  input: {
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
  }
): Promise<NoteItem> {
  const id = input.id && isValidId(input.id) ? input.id : makeDocId('note');
  const clean: NoteItem = {
    id,
    ownerId: uid,
    title: sanitizeStr(input.title, MAX_LEN.title) || 'Untitled Note',
    subject: sanitizeStr(input.subject, MAX_LEN.subject),
    content: input.content.slice(0, MAX_LEN.noteContent),
    tags: clampTags(input.tags),
    isFlashcard: Boolean(input.isFlashcard),
    question: sanitizeStr(input.question, MAX_LEN.question),
    answer: sanitizeStr(input.answer, MAX_LEN.answer),
    mastery: Math.min(3, Math.max(0, Math.floor(input.mastery ?? 0))),
    lastReviewedAt: (input.lastReviewedAt ?? '').slice(0, 32),
  };
  await enqueueVaultMutation(uid, (draft) => {
    draft.notes = input.id
      ? draft.notes.map((n) => (n.id === id ? clean : n))
      : [clean, ...draft.notes];
  });
  return clean;
}

export async function driveUpdateNoteMastery(uid: string, id: string, mastery: number): Promise<void> {
  const nextMastery = Math.min(3, Math.max(0, Math.floor(mastery)));
  const today = new Date().toISOString().slice(0, 10);
  await enqueueVaultMutation(uid, (draft) => {
    draft.notes = draft.notes.map((n) =>
      n.id === id ? { ...n, mastery: nextMastery, lastReviewedAt: today } : n
    );
  });
}

export async function driveDeleteNoteItem(uid: string, id: string): Promise<void> {
  await enqueueVaultMutation(uid, (draft) => {
    draft.notes = draft.notes.filter((n) => n.id !== id);
  });
}

/* ---------- Interview Prep ---------- */

export async function driveSaveInterviewItem(
  uid: string,
  input: {
    id?: string;
    title: string;
    category: InterviewCategory;
    difficulty: InterviewDifficulty;
    status: InterviewStatus;
    approach: string;
    link: string;
    tags: string[];
  }
): Promise<InterviewItem> {
  const id = input.id && isValidId(input.id) ? input.id : makeDocId('int');
  const cleanLink = isSafeHttpUrl(input.link) ? sanitizeStr(input.link, MAX_LEN.url) : '';
  const clean: InterviewItem = {
    id,
    ownerId: uid,
    title: sanitizeStr(input.title, MAX_LEN.interviewTitle) || 'Untitled Topic',
    category: input.category,
    difficulty: input.difficulty,
    status: input.status,
    approach: input.approach.slice(0, MAX_LEN.approach),
    link: cleanLink,
    tags: clampTags(input.tags),
  };
  await enqueueVaultMutation(uid, (draft) => {
    draft.interviews = input.id
      ? draft.interviews.map((i) => (i.id === id ? clean : i))
      : [clean, ...draft.interviews];
  });
  return clean;
}

export async function driveDeleteInterviewItem(uid: string, id: string): Promise<void> {
  await enqueueVaultMutation(uid, (draft) => {
    draft.interviews = draft.interviews.filter((i) => i.id !== id);
  });
}

/* ---------- File Metadata & Folders ---------- */

export interface DriveFileRecordInput {
  id?: string;
  mode?: 'create' | 'update';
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
}

export async function driveSaveFileRecord(uid: string, input: DriveFileRecordInput): Promise<FileRecord> {
  const id = input.id && isValidId(input.id) ? input.id : makeDocId('file');
  const isUpdate = input.mode ? input.mode === 'update' : Boolean(input.id);
  const cleanUrl = isSafeHttpUrl(input.externalUrl) ? sanitizeStr(input.externalUrl, MAX_LEN.url) : '';
  const cleanFolderId = input.folderId && isValidId(input.folderId) ? input.folderId : '';
  const saved: FileRecord = {
    id,
    ownerId: uid,
    title: sanitizeStr(input.title, MAX_LEN.fileTitle) || 'Untitled Resource',
    fileName: sanitizeStr(input.fileName, MAX_LEN.fileName),
    mimeType: sanitizeStr(input.mimeType, MAX_LEN.mimeType) || 'application/octet-stream',
    kind: input.kind,
    sizeBytes: Math.max(0, Math.floor(input.sizeBytes)),
    subject: sanitizeStr(input.subject, MAX_LEN.subject),
    notes: input.notes.slice(0, MAX_LEN.fileNotes),
    tags: clampTags(input.tags),
    externalUrl: cleanUrl,
    storageKey: sanitizeStr(input.storageKey, MAX_LEN.storageKey),
    folderId: cleanFolderId,
    chunkCount: input.chunkCount ?? 0,
    updatedAtMs: Date.now(),
  };

  await enqueueVaultMutation(uid, (draft) => {
    draft.files = isUpdate
      ? draft.files.map((f) => (f.id === id ? saved : f))
      : [saved, ...draft.files.filter((f) => f.id !== id)];
  });
  return saved;
}

export async function driveMoveFileToFolder(uid: string, fileId: string, folderId: string): Promise<void> {
  const cleanFolderId = folderId && isValidId(folderId) ? folderId : '';
  await enqueueVaultMutation(uid, (draft) => {
    draft.files = draft.files.map((f) =>
      f.id === fileId ? { ...f, folderId: cleanFolderId, updatedAtMs: Date.now() } : f
    );
  });
}

export async function driveDeleteFileRecord(uid: string, fileId: string): Promise<void> {
  await enqueueVaultMutation(uid, (draft) => {
    draft.files = draft.files.filter((f) => f.id !== fileId);
  });
}

export async function driveSaveFileFolder(
  uid: string,
  input: { id?: string; name: string; parentId?: string }
): Promise<FileFolder> {
  const id = input.id && isValidId(input.id) ? input.id : makeDocId('fld');
  const rawParent = input.parentId && isValidId(input.parentId) && input.parentId !== id ? input.parentId : '';
  const clean: FileFolder = {
    id,
    ownerId: uid,
    name: sanitizeStr(input.name, MAX_LEN.folderName) || 'New Folder',
    parentId: rawParent,
  };
  await enqueueVaultMutation(uid, (draft) => {
    const next = input.id
      ? draft.fileFolders.map((f) => (f.id === id ? clean : f))
      : [...draft.fileFolders, clean];
    draft.fileFolders = next.sort((a, b) => a.name.localeCompare(b.name));
  });
  return clean;
}

export async function driveDeleteFileFolder(
  uid: string,
  folderId: string,
  fallbackParentId: string
): Promise<void> {
  const nextParent =
    fallbackParentId && isValidId(fallbackParentId) && fallbackParentId !== folderId ? fallbackParentId : '';
  await enqueueVaultMutation(uid, (draft) => {
    draft.fileFolders = draft.fileFolders
      .filter((f) => f.id !== folderId)
      .map((f) => (f.parentId === folderId ? { ...f, parentId: nextParent } : f));
    draft.files = draft.files.map((f) =>
      (f.folderId || '') === folderId ? { ...f, folderId: nextParent } : f
    );
  });
}

export async function driveDeleteFileFolderCascade(
  uid: string,
  folderIds: string[],
  fileIds: string[]
): Promise<void> {
  const folderSet = new Set(folderIds);
  const fileSet = new Set(fileIds);
  await enqueueVaultMutation(uid, (draft) => {
    draft.fileFolders = draft.fileFolders.filter((f) => !folderSet.has(f.id));
    draft.files = draft.files.filter((f) => !fileSet.has(f.id));
  });
}

/* ---------- Fun Corner ---------- */

export async function driveSaveFunItem(
  uid: string,
  input: {
    id?: string;
    title: string;
    kind: FunKind;
    content: string;
    url: string;
    storageKey?: string;
    tag: string;
  }
): Promise<FunItem> {
  const id = input.id && isValidId(input.id) ? input.id : makeDocId('fun');
  const cleanUrl = isSafeHttpUrl(input.url) ? sanitizeStr(input.url, MAX_LEN.url) : '';
  const clean: FunItem = {
    id,
    ownerId: uid,
    title: sanitizeStr(input.title, MAX_LEN.title) || 'Untitled Fun Item',
    kind: input.kind,
    content: input.content.slice(0, MAX_LEN.funContent),
    url: cleanUrl,
    storageKey: sanitizeStr(input.storageKey ?? '', MAX_LEN.storageKey),
    tag: sanitizeStr(input.tag, MAX_LEN.funTag) || 'Chill',
  };
  await enqueueVaultMutation(uid, (draft) => {
    draft.funItems = input.id
      ? draft.funItems.map((f) => (f.id === id ? clean : f))
      : [clean, ...draft.funItems];
  });
  return clean;
}

export async function driveDeleteFunItem(uid: string, id: string): Promise<void> {
  await enqueueVaultMutation(uid, (draft) => {
    draft.funItems = draft.funItems.filter((f) => f.id !== id);
  });
}

/* ---------- MCQ Studio Decks ---------- */

export async function driveLoadMcqDeckQuestions(uid: string, deckId: string): Promise<McqQuestion[]> {
  const token = await requireToken();
  const fileId = await findDriveFileInVaultFolder(token, mcqDeckFileName(deckId));
  if (fileId) {
    const parsed = await readDriveJsonFile<unknown>(token, fileId);
    if (Array.isArray(parsed)) return parsed as McqQuestion[];
  }
  // Fallback read-only check in case legacy Firestore payload was not migrated yet
  try {
    const legacy = await loadLegacyMcqQuestions(uid, deckId);
    if (legacy.length > 0) {
      await writeDriveJsonFile(token, mcqDeckFileName(deckId), null, legacy);
    }
    return legacy;
  } catch {
    return [];
  }
}

export async function driveSaveMcqDeck(
  uid: string,
  input: {
    id?: string;
    title: string;
    subject: string;
    sourceName: string;
    questions: McqQuestion[];
    lastPracticeScore?: number;
    lastPracticeTotal?: number;
  }
): Promise<McqDeckMeta> {
  const token = await requireToken();
  const id = input.id && isValidId(input.id) ? input.id : makeDocId('mcq');
  const boundedQuestions = input.questions.slice(0, MAX_LEN.mcqMaxQuestions);
  const existingPayloadId = await findDriveFileInVaultFolder(token, mcqDeckFileName(id));
  const savedPayloadId = await writeDriveJsonFile(token, mcqDeckFileName(id), existingPayloadId, boundedQuestions);

  const answeredCount = boundedQuestions.filter((q) => q.answerIndex !== null).length;
  const metaClean: McqDeckMeta = {
    id,
    ownerId: uid,
    title: sanitizeStr(input.title, MAX_LEN.title) || 'Untitled MCQ Deck',
    subject: sanitizeStr(input.subject, MAX_LEN.subject),
    sourceName: sanitizeStr(input.sourceName, MAX_LEN.mcqSourceName),
    totalCount: boundedQuestions.length,
    answeredCount,
    lastPracticeScore: input.lastPracticeScore ?? -1,
    lastPracticeTotal: input.lastPracticeTotal ?? 0,
    driveFileId: savedPayloadId,
  };

  await enqueueVaultMutation(uid, (draft) => {
    draft.mcqDecks = input.id
      ? draft.mcqDecks.map((d) => (d.id === id ? metaClean : d))
      : [metaClean, ...draft.mcqDecks];
  });
  return metaClean;
}

export async function driveUpdateMcqDeckMeta(
  uid: string,
  deckId: string,
  patch: Partial<Pick<McqDeckMeta, 'title' | 'subject' | 'lastPracticeScore' | 'lastPracticeTotal'>>
): Promise<void> {
  await enqueueVaultMutation(uid, (draft) => {
    draft.mcqDecks = draft.mcqDecks.map((d) => {
      if (d.id !== deckId) return d;
      return {
        ...d,
        ...(patch.title !== undefined ? { title: sanitizeStr(patch.title, MAX_LEN.title) || 'Untitled MCQ Deck' } : {}),
        ...(patch.subject !== undefined ? { subject: sanitizeStr(patch.subject, MAX_LEN.subject) } : {}),
        ...(patch.lastPracticeScore !== undefined
          ? { lastPracticeScore: Math.max(-1, Math.min(1000, Math.floor(patch.lastPracticeScore))) }
          : {}),
        ...(patch.lastPracticeTotal !== undefined
          ? { lastPracticeTotal: Math.max(0, Math.min(1000, Math.floor(patch.lastPracticeTotal))) }
          : {}),
      };
    });
  });
}

export async function driveDeleteMcqDeck(uid: string, deckId: string): Promise<void> {
  const token = await requireToken();
  const payloadFileId = await findDriveFileInVaultFolder(token, mcqDeckFileName(deckId));
  if (payloadFileId) {
    await deleteDriveFile(token, payloadFileId).catch(() => undefined);
  }
  await enqueueVaultMutation(uid, (draft) => {
    draft.mcqDecks = draft.mcqDecks.filter((d) => d.id !== deckId);
  });
}

/* ---------- Sem VI Starter Pack & Timetable Import ---------- */

export async function driveImportSem6Timetable(
  uid: string,
  batch: 'B1' | 'B2' | 'Both'
): Promise<TimetableEntry[]> {
  const { buildSem6Timetable } = await import('../data/sem6Data');
  const slots = buildSem6Timetable(batch);
  const newEntries: TimetableEntry[] = slots.map((slot, idx) => ({
    id: `sem6_tt_${String(idx + 1).padStart(2, '0')}`,
    ownerId: uid,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    subject: sanitizeStr(slot.subject, MAX_LEN.timetableSubject),
    room: sanitizeStr(slot.room, MAX_LEN.room),
    instructor: sanitizeStr(slot.instructor, MAX_LEN.instructor),
    kind: slot.kind,
  }));

  await enqueueVaultMutation(uid, (draft) => {
    const newIds = new Set(newEntries.map((e) => e.id));
    draft.timetable = [...newEntries, ...draft.timetable.filter((t) => !newIds.has(t.id))];
  });
  return newEntries;
}

export async function driveSeedStarterPack(
  uid: string,
  profile: UserProfile,
  batch: 'B1' | 'B2' | 'Both' = 'Both'
): Promise<VaultDatabaseState> {
  if (profile.starterPackLoaded && cachedVaultState) {
    return cachedVaultState;
  }

  const { buildSem6Timetable, SEM6_STARTER_LABS, SEM6_STARTER_NOTES } = await import('../data/sem6Data');
  const timetableSlots = buildSem6Timetable(batch).map((item, idx) => ({
    id: `sem6_tt_${String(idx + 1).padStart(2, '0')}`,
    ownerId: uid,
    day: item.day,
    startTime: item.startTime,
    endTime: item.endTime,
    subject: sanitizeStr(item.subject, MAX_LEN.timetableSubject),
    room: sanitizeStr(item.room, MAX_LEN.room),
    instructor: sanitizeStr(item.instructor, MAX_LEN.instructor),
    kind: item.kind,
  }));

  const starterLabs: LabProgram[] = SEM6_STARTER_LABS.map((item, idx) => ({
    id: `sem6_lab_${idx + 1}`,
    ownerId: uid,
    title: sanitizeStr(item.title, MAX_LEN.title),
    subject: sanitizeStr(item.subject, MAX_LEN.subject),
    experimentNo: sanitizeStr(item.experimentNo, MAX_LEN.experimentNo),
    language: item.language,
    code: item.code.slice(0, MAX_LEN.code),
    notes: item.notes.slice(0, MAX_LEN.labNotes),
    tags: clampTags(item.tags),
    status: item.status,
  }));

  const starterNotes: NoteItem[] = SEM6_STARTER_NOTES.map((item, idx) => ({
    id: `sem6_note_${idx + 1}`,
    ownerId: uid,
    title: sanitizeStr(item.title, MAX_LEN.title),
    subject: sanitizeStr(item.subject, MAX_LEN.subject),
    content: item.content.slice(0, MAX_LEN.noteContent),
    tags: clampTags(item.tags),
    isFlashcard: item.isFlashcard,
    question: sanitizeStr(item.question, MAX_LEN.question),
    answer: sanitizeStr(item.answer, MAX_LEN.answer),
    mastery: 0,
    lastReviewedAt: '',
  }));

  return enqueueVaultMutation(uid, (draft) => {
    const ttIds = new Set(timetableSlots.map((t) => t.id));
    const labIds = new Set(starterLabs.map((l) => l.id));
    const noteIds = new Set(starterNotes.map((n) => n.id));
    draft.timetable = [...timetableSlots, ...draft.timetable.filter((t) => !ttIds.has(t.id))];
    draft.labs = [...starterLabs, ...draft.labs.filter((l) => !labIds.has(l.id))];
    draft.notes = [...starterNotes, ...draft.notes.filter((n) => !noteIds.has(n.id))];

    const newXp = draft.profile.xp + 40;
    draft.profile = {
      ...draft.profile,
      starterPackLoaded: true,
      xp: newXp,
      level: computeRank(newXp).level,
      dailyXpEarned: draft.profile.dailyXpEarned + 40,
    };
    return draft;
  });
}
