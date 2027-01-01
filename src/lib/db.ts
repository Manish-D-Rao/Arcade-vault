import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getDocsFromServer,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  base64ChunksToBlob,
  encodeCloudChunkAt,
  getCloudChunkCount,
  MAX_CLOUD_CHUNKS,
} from './fileVault';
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

const LIST_LIMIT = 100;

function sanitizeStr(val: string, max: number): string {
  return val.trim().slice(0, max);
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

export function makeFileDocId(): string {
  return makeDocId('file');
}

export function isValidId(id: string): boolean {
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

export async function ensureUserProfile(uid: string, displayName: string): Promise<UserProfile> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  const today = getTodayDateString();
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as UserProfile;
      const needsDayRollover = data.dailyQuestDate !== today || data.lastActiveDate !== today;
      if (needsDayRollover) {
        const nextStreak = computeNextStreak(data.lastActiveDate, data.streakCount, today);
        const nextCompleted = data.dailyQuestDate === today ? data.completedQuestIds.slice(0, MAX_LEN.maxQuestIds) : [];
        const nextDailyXp = data.dailyQuestDate === today ? data.dailyXpEarned : 0;
        await updateDoc(ref, {
          lastActiveDate: today,
          dailyQuestDate: today,
          streakCount: nextStreak,
          completedQuestIds: nextCompleted,
          dailyXpEarned: nextDailyXp,
          updatedAt: serverTimestamp(),
        });
        return {
          ...data,
          lastActiveDate: today,
          dailyQuestDate: today,
          streakCount: nextStreak,
          completedQuestIds: nextCompleted,
          dailyXpEarned: nextDailyXp,
        };
      }
      return data;
    }

    const freshProfile: UserProfile = {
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

    await setDoc(ref, {
      ...freshProfile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return freshProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateProfileProgress(
  uid: string,
  patch: Partial<
    Pick<
      UserProfile,
      'xp' | 'level' | 'dailyXpEarned' | 'completedQuestIds' | 'activeTheme' | 'bestSnakeScore' | 'bestMemoryMoves' | 'starterPackLoaded'
    >
  >
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const cleanPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.xp !== undefined) cleanPatch.xp = Math.max(0, Math.floor(patch.xp));
    if (patch.level !== undefined) cleanPatch.level = Math.max(1, Math.floor(patch.level));
    if (patch.dailyXpEarned !== undefined) cleanPatch.dailyXpEarned = Math.max(0, Math.floor(patch.dailyXpEarned));
    if (patch.completedQuestIds !== undefined) {
      cleanPatch.completedQuestIds = patch.completedQuestIds.slice(0, MAX_LEN.maxQuestIds);
    }
    if (patch.activeTheme !== undefined) cleanPatch.activeTheme = patch.activeTheme as ThemeId;
    if (patch.bestSnakeScore !== undefined) cleanPatch.bestSnakeScore = Math.max(0, Math.floor(patch.bestSnakeScore));
    if (patch.bestMemoryMoves !== undefined) cleanPatch.bestMemoryMoves = Math.max(0, Math.floor(patch.bestMemoryMoves));
    if (patch.starterPackLoaded !== undefined) cleanPatch.starterPackLoaded = patch.starterPackLoaded;

    await updateDoc(doc(db, 'users', uid), cleanPatch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/* ---------- Load All Inventory Collections (bounded one-time reads) ---------- */

export interface InventorySnapshot {
  timetable: TimetableEntry[];
  labs: LabProgram[];
  notes: NoteItem[];
  interviews: InterviewItem[];
  files: FileRecord[];
  fileFolders: FileFolder[];
  funItems: FunItem[];
  mcqDecks: McqDeckMeta[];
}

function mapFileDocsNewest(docs: Array<{ id: string; data: () => Record<string, unknown> }>): FileRecord[] {
  return docs
    .map((d) => {
      const data = d.data();
      const val = data.updatedAt as { toMillis?: () => number } | undefined;
      const updatedAtMs = typeof val?.toMillis === 'function' ? val.toMillis() : 0;
      return { id: d.id, data, updatedAtMs };
    })
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
    .map(({ id, data, updatedAtMs }) => ({ id, ...data, updatedAtMs }) as FileRecord);
}

export function subscribeCloudFilesAndFolders(
  uid: string,
  onData: (payload: { files: FileRecord[]; fileFolders: FileFolder[] }) => void,
  onError?: (err: unknown) => void
): () => void {
  const base = `users/${uid}`;
  const filesQ = query(collection(db, base, 'files'), where('ownerId', '==', uid), limit(LIST_LIMIT));
  const foldersQ = query(collection(db, base, 'fileFolders'), where('ownerId', '==', uid), limit(LIST_LIMIT));

  let latestFiles: FileRecord[] | null = null;
  let latestFolders: FileFolder[] | null = null;

  const emitIfReady = () => {
    if (latestFiles !== null && latestFolders !== null) {
      onData({ files: latestFiles, fileFolders: latestFolders });
    }
  };

  const unsubFiles = onSnapshot(
    filesQ,
    (snap) => {
      latestFiles = mapFileDocsNewest(snap.docs);
      emitIfReady();
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, `${base}/files`);
    }
  );

  const unsubFolders = onSnapshot(
    foldersQ,
    (snap) => {
      latestFolders = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<FileFolder, 'id'>) }))
        .sort((a, b) => a.name.localeCompare(b.name));
      emitIfReady();
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, `${base}/fileFolders`);
    }
  );

  return () => {
    unsubFiles();
    unsubFolders();
  };
}

export async function loadCloudFilesAndFolders(
  uid: string
): Promise<{ files: FileRecord[]; fileFolders: FileFolder[] }> {
  const base = `users/${uid}`;
  try {
    const filesQ = query(collection(db, base, 'files'), where('ownerId', '==', uid), limit(LIST_LIMIT));
    const foldersQ = query(collection(db, base, 'fileFolders'), where('ownerId', '==', uid), limit(LIST_LIMIT));
    const [fileSnap, folderSnap] = await Promise.all([
      getDocsFromServer(filesQ).catch(() => getDocs(filesQ)),
      getDocsFromServer(foldersQ).catch(() => getDocs(foldersQ)),
    ]);
    const fileFolders = folderSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<FileFolder, 'id'>) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return {
      files: mapFileDocsNewest(fileSnap.docs),
      fileFolders,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `${base}/files`);
  }
}

export async function loadAllInventory(uid: string): Promise<InventorySnapshot> {
  const base = `users/${uid}`;
  const getUpdatedMs = (data: Record<string, unknown>): number => {
    const val = data.updatedAt as { toMillis?: () => number } | undefined;
    return typeof val?.toMillis === 'function' ? val.toMillis() : 0;
  };
  const sortNewest = <T extends { id: string }>(docs: Array<{ id: string; data: () => Record<string, unknown> }>): T[] =>
    docs
      .map((d) => ({ data: d.data(), id: d.id, ts: getUpdatedMs(d.data()) }))
      .sort((a, b) => b.ts - a.ts)
      .map(({ id, data }) => ({ id, ...data }) as T);

  try {
    const filesQ = query(collection(db, base, 'files'), where('ownerId', '==', uid), limit(LIST_LIMIT));
    const foldersQ = query(collection(db, base, 'fileFolders'), where('ownerId', '==', uid), limit(LIST_LIMIT));
    const [ttSnap, labSnap, noteSnap, intSnap, fileSnap, folderSnap, funSnap, mcqSnap] = await Promise.all([
      getDocs(query(collection(db, base, 'timetable'), where('ownerId', '==', uid), limit(LIST_LIMIT))),
      getDocs(query(collection(db, base, 'labs'), where('ownerId', '==', uid), limit(LIST_LIMIT))),
      getDocs(query(collection(db, base, 'notes'), where('ownerId', '==', uid), limit(LIST_LIMIT))),
      getDocs(query(collection(db, base, 'interviews'), where('ownerId', '==', uid), limit(LIST_LIMIT))),
      getDocsFromServer(filesQ).catch(() => getDocs(filesQ)),
      getDocsFromServer(foldersQ).catch(() => getDocs(foldersQ)),
      getDocs(query(collection(db, base, 'funItems'), where('ownerId', '==', uid), limit(LIST_LIMIT))),
      getDocs(query(collection(db, base, 'mcqDecks'), where('ownerId', '==', uid), limit(LIST_LIMIT))),
    ]);

    const fileFolders = folderSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<FileFolder, 'id'>) }))
      .sort((a, b) => a.name.localeCompare(b.name));

    return {
      timetable: ttSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TimetableEntry, 'id'>) })),
      labs: sortNewest<LabProgram>(labSnap.docs),
      notes: sortNewest<NoteItem>(noteSnap.docs),
      interviews: sortNewest<InterviewItem>(intSnap.docs),
      files: mapFileDocsNewest(fileSnap.docs),
      fileFolders,
      funItems: sortNewest<FunItem>(funSnap.docs),
      mcqDecks: sortNewest<McqDeckMeta>(mcqSnap.docs),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, base);
  }
}

/* ---------- Timetable CRUD ---------- */

export async function saveTimetableEntry(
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
  const path = `users/${uid}/timetable/${id}`;
  const clean = {
    ownerId: uid,
    day: input.day,
    startTime: /^\d{2}:\d{2}$/.test(input.startTime) ? input.startTime : '09:00',
    endTime: /^\d{2}:\d{2}$/.test(input.endTime) ? input.endTime : '10:00',
    subject: sanitizeStr(input.subject, MAX_LEN.timetableSubject) || 'Untitled Class',
    room: sanitizeStr(input.room, MAX_LEN.room),
    instructor: sanitizeStr(input.instructor, MAX_LEN.instructor),
    kind: input.kind,
  };
  try {
    const ref = doc(db, 'users', uid, 'timetable', id);
    if (input.id) {
      await updateDoc(ref, {
        day: clean.day,
        startTime: clean.startTime,
        endTime: clean.endTime,
        subject: clean.subject,
        room: clean.room,
        instructor: clean.instructor,
        kind: clean.kind,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    return { id, ...clean };
  } catch (error) {
    handleFirestoreError(error, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteTimetableEntry(uid: string, id: string): Promise<void> {
  const path = `users/${uid}/timetable/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'timetable', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/* ---------- Lab Program CRUD ---------- */

export async function saveLabProgram(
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
  const path = `users/${uid}/labs/${id}`;
  const clean = {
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
  try {
    const ref = doc(db, 'users', uid, 'labs', id);
    if (input.id) {
      await updateDoc(ref, {
        title: clean.title,
        subject: clean.subject,
        experimentNo: clean.experimentNo,
        language: clean.language,
        code: clean.code,
        notes: clean.notes,
        tags: clean.tags,
        status: clean.status,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    return { id, ...clean };
  } catch (error) {
    handleFirestoreError(error, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteLabProgram(uid: string, id: string): Promise<void> {
  const path = `users/${uid}/labs/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'labs', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/* ---------- Note & Flashcard CRUD ---------- */

export async function saveNoteItem(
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
  const path = `users/${uid}/notes/${id}`;
  const clean = {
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
  try {
    const ref = doc(db, 'users', uid, 'notes', id);
    if (input.id) {
      await updateDoc(ref, {
        title: clean.title,
        subject: clean.subject,
        content: clean.content,
        tags: clean.tags,
        isFlashcard: clean.isFlashcard,
        question: clean.question,
        answer: clean.answer,
        mastery: clean.mastery,
        lastReviewedAt: clean.lastReviewedAt,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    return { id, ...clean };
  } catch (error) {
    handleFirestoreError(error, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function updateNoteMastery(uid: string, id: string, mastery: number): Promise<void> {
  const path = `users/${uid}/notes/${id}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'notes', id), {
      mastery: Math.min(3, Math.max(0, Math.floor(mastery))),
      lastReviewedAt: new Date().toISOString().slice(0, 10),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteNoteItem(uid: string, id: string): Promise<void> {
  const path = `users/${uid}/notes/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'notes', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/* ---------- Interview Prep CRUD ---------- */

export async function saveInterviewItem(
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
  const path = `users/${uid}/interviews/${id}`;
  const cleanLink = isSafeHttpUrl(input.link) ? sanitizeStr(input.link, MAX_LEN.url) : '';
  const clean = {
    ownerId: uid,
    title: sanitizeStr(input.title, MAX_LEN.interviewTitle) || 'Untitled Topic',
    category: input.category,
    difficulty: input.difficulty,
    status: input.status,
    approach: input.approach.slice(0, MAX_LEN.approach),
    link: cleanLink,
    tags: clampTags(input.tags),
  };
  try {
    const ref = doc(db, 'users', uid, 'interviews', id);
    if (input.id) {
      await updateDoc(ref, {
        title: clean.title,
        category: clean.category,
        difficulty: clean.difficulty,
        status: clean.status,
        approach: clean.approach,
        link: clean.link,
        tags: clean.tags,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    return { id, ...clean };
  } catch (error) {
    handleFirestoreError(error, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteInterviewItem(uid: string, id: string): Promise<void> {
  const path = `users/${uid}/interviews/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'interviews', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/* ---------- File / Paper Metadata CRUD ---------- */

export interface FileRecordInput {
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

function buildCleanFileRecord(uid: string, input: FileRecordInput) {
  const cleanUrl = isSafeHttpUrl(input.externalUrl) ? sanitizeStr(input.externalUrl, MAX_LEN.url) : '';
  const cleanFolderId = input.folderId && isValidId(input.folderId) ? input.folderId : '';
  const cleanChunkCount =
    typeof input.chunkCount === 'number' && Number.isFinite(input.chunkCount)
      ? Math.max(0, Math.min(MAX_CLOUD_CHUNKS, Math.floor(input.chunkCount)))
      : undefined;
  return {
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
    ...(cleanChunkCount !== undefined ? { chunkCount: cleanChunkCount } : {}),
  };
}

export async function saveFileRecord(uid: string, input: FileRecordInput): Promise<FileRecord> {
  const id = input.id && isValidId(input.id) ? input.id : makeDocId('file');
  const isUpdate = input.mode ? input.mode === 'update' : Boolean(input.id);
  const path = `users/${uid}/files/${id}`;
  const clean = buildCleanFileRecord(uid, input);
  try {
    const ref = doc(db, 'users', uid, 'files', id);
    if (isUpdate) {
      const patch: Record<string, unknown> = {
        title: clean.title,
        fileName: clean.fileName,
        mimeType: clean.mimeType,
        kind: clean.kind,
        sizeBytes: clean.sizeBytes,
        subject: clean.subject,
        notes: clean.notes,
        tags: clean.tags,
        externalUrl: clean.externalUrl,
        storageKey: clean.storageKey,
        folderId: clean.folderId,
        updatedAt: serverTimestamp(),
      };
      if (clean.chunkCount !== undefined) {
        patch.chunkCount = clean.chunkCount;
      }
      await withWriteTimeout(updateDoc(ref, patch), 'Updating file metadata', 12_000);
    } else {
      await withWriteTimeout(
        setDoc(ref, { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }),
        'Saving file metadata',
        12_000
      );
    }
    return { id, ...clean, updatedAtMs: Date.now() };
  } catch (error) {
    handleFirestoreError(error, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

const CHUNK_QUERY_LIMIT = MAX_CLOUD_CHUNKS + 10;

async function deleteAllFileChunks(uid: string, fileId: string): Promise<void> {
  const chunksCol = collection(db, 'users', uid, 'files', fileId, 'chunks');
  while (true) {
    const snap = await getDocs(query(chunksCol, limit(400)));
    if (snap.empty) break;
    const delBatch = writeBatch(db);
    snap.docs.forEach((d) => delBatch.delete(d.ref));
    await delBatch.commit();
    if (snap.docs.length < 400) break;
  }
}

async function deleteKnownFileChunks(uid: string, fileId: string, count: number): Promise<void> {
  if (count <= 0) return;
  for (let start = 0; start < count; start += 400) {
    const delBatch = writeBatch(db);
    const end = Math.min(count, start + 400);
    for (let i = start; i < end; i++) {
      delBatch.delete(doc(db, 'users', uid, 'files', fileId, 'chunks', `chunk_${i}`));
    }
    await delBatch.commit();
  }
}

export async function deleteCloudFileChunks(uid: string, fileId: string): Promise<void> {
  const path = `users/${uid}/files/${fileId}/chunks`;
  try {
    await deleteAllFileChunks(uid, fileId);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

const CHUNK_WRITE_CONCURRENCY = 4; // 4 * ~720 KB (~2.88 MB) keeps WebChannel fast without mega-batch stalls
const CHUNK_WRITE_TIMEOUT_MS = 35_000;

function withWriteTimeout<T>(promise: Promise<T>, label: string, timeoutMs = CHUNK_WRITE_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(`${label} timed out. Check your internet connection and try again.`));
    }, timeoutMs);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function runConcurrentTasks<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  let nextIdx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) break;
      await worker(items[idx]);
    }
  });
  await Promise.all(workers);
}

export async function uploadCloudFileWithRecord(
  uid: string,
  blob: Blob,
  input: Omit<FileRecordInput, 'mode' | 'chunkCount'>,
  onProgress?: (completedChunks: number, totalChunks: number) => void
): Promise<FileRecord> {
  const totalChunks = getCloudChunkCount(blob.size);
  const id = input.id && isValidId(input.id) ? input.id : makeFileDocId();
  const path = `users/${uid}/files/${id}`;
  const clean = buildCleanFileRecord(uid, { ...input, id, chunkCount: totalChunks });
  const fileRef = doc(db, 'users', uid, 'files', id);

  let completedChunks = 0;
  onProgress?.(0.05, totalChunks);

  const headIndices: number[] = [];
  for (let i = 0; i < totalChunks - 1; i++) {
    headIndices.push(i);
  }

  try {
    if (headIndices.length > 0) {
      await runConcurrentTasks(headIndices, CHUNK_WRITE_CONCURRENCY, async (index) => {
        const chunkData = await encodeCloudChunkAt(blob, index);
        const ts = serverTimestamp();
        const chunkRef = doc(db, 'users', uid, 'files', id, 'chunks', `chunk_${index}`);
        await withWriteTimeout(
          setDoc(chunkRef, {
            ownerId: uid,
            fileId: id,
            index,
            data: chunkData,
            createdAt: ts,
            updatedAt: ts,
          }),
          `Uploading chunk ${index + 1}`
        );
        completedChunks += 1;
        onProgress?.(completedChunks, totalChunks);
      });
    }

    // Atomic final commit writes last chunk (~720 KB max) + FileRecord metadata together
    const lastIndex = totalChunks - 1;
    const lastData = await encodeCloudChunkAt(blob, lastIndex);
    const ts = serverTimestamp();
    const finalBatch = writeBatch(db);
    finalBatch.set(doc(db, 'users', uid, 'files', id, 'chunks', `chunk_${lastIndex}`), {
      ownerId: uid,
      fileId: id,
      index: lastIndex,
      data: lastData,
      createdAt: ts,
      updatedAt: ts,
    });
    finalBatch.set(fileRef, { ...clean, createdAt: ts, updatedAt: ts });
    await withWriteTimeout(finalBatch.commit(), 'Saving file record');

    completedChunks += 1;
    onProgress?.(totalChunks, totalChunks);
    return { id, ...clean, updatedAtMs: Date.now() };
  } catch (error) {
    await deleteAllFileChunks(uid, id).catch(() => undefined);
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function replaceCloudFileWithRecord(
  uid: string,
  fileId: string,
  blob: Blob,
  input: Omit<FileRecordInput, 'id' | 'mode' | 'chunkCount'>,
  previousChunkCount?: number,
  onProgress?: (completedChunks: number, totalChunks: number) => void
): Promise<FileRecord> {
  const totalChunks = getCloudChunkCount(blob.size);
  const path = `users/${uid}/files/${fileId}`;
  const clean = buildCleanFileRecord(uid, { ...input, id: fileId, chunkCount: totalChunks });
  const fileRef = doc(db, 'users', uid, 'files', fileId);

  try {
    if (typeof previousChunkCount === 'number') {
      if (previousChunkCount > 0) {
        await deleteKnownFileChunks(uid, fileId, previousChunkCount);
      }
    } else {
      await deleteAllFileChunks(uid, fileId);
    }

    let completedChunks = 0;
    onProgress?.(0.05, totalChunks);

    const headIndices: number[] = [];
    for (let i = 0; i < totalChunks - 1; i++) {
      headIndices.push(i);
    }

    if (headIndices.length > 0) {
      await runConcurrentTasks(headIndices, CHUNK_WRITE_CONCURRENCY, async (index) => {
        const chunkData = await encodeCloudChunkAt(blob, index);
        const ts = serverTimestamp();
        const chunkRef = doc(db, 'users', uid, 'files', fileId, 'chunks', `chunk_${index}`);
        await withWriteTimeout(
          setDoc(chunkRef, {
            ownerId: uid,
            fileId,
            index,
            data: chunkData,
            createdAt: ts,
            updatedAt: ts,
          }),
          `Replacing chunk ${index + 1}`
        );
        completedChunks += 1;
        onProgress?.(completedChunks, totalChunks);
      });
    }

    const lastIndex = totalChunks - 1;
    const lastData = await encodeCloudChunkAt(blob, lastIndex);
    const ts = serverTimestamp();
    const finalBatch = writeBatch(db);
    finalBatch.set(doc(db, 'users', uid, 'files', fileId, 'chunks', `chunk_${lastIndex}`), {
      ownerId: uid,
      fileId,
      index: lastIndex,
      data: lastData,
      createdAt: ts,
      updatedAt: ts,
    });
    finalBatch.update(fileRef, {
      title: clean.title,
      fileName: clean.fileName,
      mimeType: clean.mimeType,
      kind: clean.kind,
      sizeBytes: clean.sizeBytes,
      subject: clean.subject,
      notes: clean.notes,
      tags: clean.tags,
      externalUrl: clean.externalUrl,
      storageKey: clean.storageKey,
      folderId: clean.folderId,
      chunkCount: totalChunks,
      updatedAt: ts,
    });
    await withWriteTimeout(finalBatch.commit(), 'Updating file record');

    completedChunks += 1;
    onProgress?.(totalChunks, totalChunks);
    return { id: fileId, ...clean, updatedAtMs: Date.now() };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveCloudFileChunks(
  uid: string,
  fileId: string,
  chunks: string[],
  previousChunkCount?: number
): Promise<void> {
  const path = `users/${uid}/files/${fileId}/chunks`;
  try {
    if (typeof previousChunkCount === 'number') {
      if (previousChunkCount > 0) {
        await deleteKnownFileChunks(uid, fileId, previousChunkCount);
      }
    } else {
      await deleteAllFileChunks(uid, fileId);
    }

    const indices = chunks.map((_, idx) => idx);
    await runConcurrentTasks(indices, CHUNK_WRITE_CONCURRENCY, async (index) => {
      const ts = serverTimestamp();
      const chunkRef = doc(db, 'users', uid, 'files', fileId, 'chunks', `chunk_${index}`);
      await withWriteTimeout(
        setDoc(chunkRef, {
          ownerId: uid,
          fileId,
          index,
          data: chunks[index],
          createdAt: ts,
          updatedAt: ts,
        }),
        `Uploading chunk ${index + 1}`
      );
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadCloudFileBlob(ownerId: string, fileId: string, mimeType: string): Promise<Blob | null> {
  const path = `users/${ownerId}/files/${fileId}/chunks`;
  try {
    const chunksQuery = query(
      collection(db, 'users', ownerId, 'files', fileId, 'chunks'),
      limit(CHUNK_QUERY_LIMIT)
    );
    const snap = await getDocsFromServer(chunksQuery).catch(() => getDocs(chunksQuery));
    if (snap.empty) return null;
    const chunks = snap.docs
      .map((d) => d.data() as { index?: number; data?: string })
      .filter((c) => typeof c.data === 'string' && typeof c.index === 'number')
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      .map((c) => c.data as string);
    if (chunks.length === 0) return null;
    return base64ChunksToBlob(chunks, mimeType);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function moveFileToFolder(uid: string, fileId: string, folderId: string): Promise<void> {
  const path = `users/${uid}/files/${fileId}`;
  const cleanFolderId = folderId && isValidId(folderId) ? folderId : '';
  try {
    await updateDoc(doc(db, 'users', uid, 'files', fileId), {
      folderId: cleanFolderId,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteFileRecord(uid: string, id: string): Promise<void> {
  const path = `users/${uid}/files/${id}`;
  try {
    await deleteAllFileChunks(uid, id);
    await deleteDoc(doc(db, 'users', uid, 'files', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/* ---------- File Folders Tree CRUD ---------- */

export async function saveFileFolder(
  uid: string,
  input: {
    id?: string;
    name: string;
    parentId?: string;
  }
): Promise<FileFolder> {
  const id = input.id && isValidId(input.id) ? input.id : makeDocId('fld');
  const path = `users/${uid}/fileFolders/${id}`;
  const rawParent = input.parentId && isValidId(input.parentId) && input.parentId !== id ? input.parentId : '';
  const clean = {
    ownerId: uid,
    name: sanitizeStr(input.name, MAX_LEN.folderName) || 'New Folder',
    parentId: rawParent,
  };
  try {
    const ref = doc(db, 'users', uid, 'fileFolders', id);
    if (input.id) {
      await updateDoc(ref, {
        name: clean.name,
        parentId: clean.parentId,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    return { id, ...clean };
  } catch (error) {
    handleFirestoreError(error, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteFileFolder(
  uid: string,
  folderId: string,
  fallbackParentId: string,
  childFolderIds: string[],
  childFileIds: string[]
): Promise<void> {
  const path = `users/${uid}/fileFolders/${folderId}`;
  const nextParent = fallbackParentId && isValidId(fallbackParentId) && fallbackParentId !== folderId ? fallbackParentId : '';
  try {
    const ts = serverTimestamp();
    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

    for (const childId of childFolderIds) {
      if (childId !== folderId && isValidId(childId)) {
        ops.push((b) =>
          b.update(doc(db, 'users', uid, 'fileFolders', childId), {
            parentId: nextParent,
            updatedAt: ts,
          })
        );
      }
    }

    for (const fileId of childFileIds) {
      if (isValidId(fileId)) {
        ops.push((b) =>
          b.update(doc(db, 'users', uid, 'files', fileId), {
            folderId: nextParent,
            updatedAt: ts,
          })
        );
      }
    }

    ops.push((b) => b.delete(doc(db, 'users', uid, 'fileFolders', folderId)));

    for (let start = 0; start < ops.length; start += 400) {
      const batchWrite = writeBatch(db);
      ops.slice(start, start + 400).forEach((apply) => apply(batchWrite));
      await batchWrite.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteFileFolderCascade(
  uid: string,
  folderIds: string[],
  fileIds: string[]
): Promise<void> {
  const path = `users/${uid}/fileFolders`;
  try {
    for (const fileId of fileIds) {
      if (isValidId(fileId)) {
        await deleteFileRecord(uid, fileId);
      }
    }

    const validFolders = folderIds.filter((fid) => isValidId(fid));
    for (let start = 0; start < validFolders.length; start += 400) {
      const batchWrite = writeBatch(db);
      validFolders.slice(start, start + 400).forEach((fid) => {
        batchWrite.delete(doc(db, 'users', uid, 'fileFolders', fid));
      });
      await batchWrite.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/* ---------- Fun Corner CRUD ---------- */

export async function saveFunItem(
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
  const path = `users/${uid}/funItems/${id}`;
  const cleanUrl = isSafeHttpUrl(input.url) ? sanitizeStr(input.url, MAX_LEN.url) : '';
  const clean = {
    ownerId: uid,
    title: sanitizeStr(input.title, MAX_LEN.title) || 'Untitled Fun Item',
    kind: input.kind,
    content: input.content.slice(0, MAX_LEN.funContent),
    url: cleanUrl,
    storageKey: sanitizeStr(input.storageKey ?? '', MAX_LEN.storageKey),
    tag: sanitizeStr(input.tag, MAX_LEN.funTag) || 'Chill',
  };
  try {
    const ref = doc(db, 'users', uid, 'funItems', id);
    if (input.id) {
      await updateDoc(ref, {
        title: clean.title,
        kind: clean.kind,
        content: clean.content,
        url: clean.url,
        storageKey: clean.storageKey,
        tag: clean.tag,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, { ...clean, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    return { id, ...clean };
  } catch (error) {
    handleFirestoreError(error, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteFunItem(uid: string, id: string): Promise<void> {
  const path = `users/${uid}/funItems/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'funItems', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/* ---------- Sem VI Section B Timetable & Starter Pack ---------- */

export async function importSem6Timetable(
  uid: string,
  batch: 'B1' | 'B2' | 'Both'
): Promise<void> {
  const path = `users/${uid}/timetable`;
  try {
    const { buildSem6Timetable } = await import('../data/sem6Data');
    const slots = buildSem6Timetable(batch);
    const batchWrite = writeBatch(db);
    const ts = serverTimestamp();

    slots.forEach((slot, idx) => {
      const id = `sem6_tt_${String(idx + 1).padStart(2, '0')}`;
      batchWrite.set(doc(db, 'users', uid, 'timetable', id), {
        ownerId: uid,
        day: slot.day,
        startTime: slot.startTime,
        endTime: slot.endTime,
        subject: sanitizeStr(slot.subject, MAX_LEN.timetableSubject),
        room: sanitizeStr(slot.room, MAX_LEN.room),
        instructor: sanitizeStr(slot.instructor, MAX_LEN.instructor),
        kind: slot.kind,
        createdAt: ts,
        updatedAt: ts,
      });
    });

    await batchWrite.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function seedStarterPack(
  uid: string,
  profile: UserProfile,
  batch: 'B1' | 'B2' | 'Both' = 'Both'
): Promise<void> {
  if (profile.starterPackLoaded) return;
  const path = `users/${uid}`;
  try {
    const { buildSem6Timetable, SEM6_STARTER_LABS, SEM6_STARTER_NOTES } = await import('../data/sem6Data');
    const batchWrite = writeBatch(db);
    const ts = serverTimestamp();

    const timetableSlots = buildSem6Timetable(batch);
    timetableSlots.forEach((item, idx) => {
      const id = `sem6_tt_${String(idx + 1).padStart(2, '0')}`;
      batchWrite.set(doc(db, 'users', uid, 'timetable', id), {
        ownerId: uid,
        day: item.day,
        startTime: item.startTime,
        endTime: item.endTime,
        subject: sanitizeStr(item.subject, MAX_LEN.timetableSubject),
        room: sanitizeStr(item.room, MAX_LEN.room),
        instructor: sanitizeStr(item.instructor, MAX_LEN.instructor),
        kind: item.kind,
        createdAt: ts,
        updatedAt: ts,
      });
    });

    SEM6_STARTER_LABS.forEach((item, idx) => {
      batchWrite.set(doc(db, 'users', uid, 'labs', `sem6_lab_${idx + 1}`), {
        ownerId: uid,
        title: sanitizeStr(item.title, MAX_LEN.title),
        subject: sanitizeStr(item.subject, MAX_LEN.subject),
        experimentNo: sanitizeStr(item.experimentNo, MAX_LEN.experimentNo),
        language: item.language,
        code: item.code.slice(0, MAX_LEN.code),
        notes: item.notes.slice(0, MAX_LEN.labNotes),
        tags: clampTags(item.tags),
        status: item.status,
        createdAt: ts,
        updatedAt: ts,
      });
    });

    SEM6_STARTER_NOTES.forEach((item, idx) => {
      batchWrite.set(doc(db, 'users', uid, 'notes', `sem6_note_${idx + 1}`), {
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
        createdAt: ts,
        updatedAt: ts,
      });
    });

    const newXp = profile.xp + 40;
    const newLevel = computeRank(newXp).level;
    batchWrite.update(doc(db, 'users', uid), {
      starterPackLoaded: true,
      xp: newXp,
      level: newLevel,
      dailyXpEarned: profile.dailyXpEarned + 40,
      updatedAt: ts,
    });

    await batchWrite.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/* ---------- MCQ Studio Decks CRUD ---------- */

export async function loadMcqDeckQuestions(uid: string, deckId: string): Promise<McqQuestion[]> {
  const path = `users/${uid}/mcqDecks/${deckId}/payload/questions`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'mcqDecks', deckId, 'payload', 'questions'));
    if (!snap.exists()) return [];
    const data = snap.data() as { questionsJson?: string };
    if (typeof data.questionsJson !== 'string') return [];
    const parsed = JSON.parse(data.questionsJson) as unknown;
    return Array.isArray(parsed) ? (parsed as McqQuestion[]) : [];
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveMcqDeck(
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
  const id = input.id && isValidId(input.id) ? input.id : makeDocId('mcq');
  const path = `users/${uid}/mcqDecks/${id}`;

  const boundedQuestions = input.questions.slice(0, MAX_LEN.mcqMaxQuestions);
  const questionsJson = JSON.stringify(boundedQuestions);
  if (questionsJson.length > MAX_LEN.mcqQuestionsJson) {
    throw new Error('This MCQ deck exceeds the saved size limit (~440 KB). Split it into smaller decks or keep it as a downloaded JSON file.');
  }

  const answeredCount = boundedQuestions.filter((q) => q.answerIndex !== null).length;
  const metaClean = {
    ownerId: uid,
    title: sanitizeStr(input.title, MAX_LEN.title) || 'Untitled MCQ Deck',
    subject: sanitizeStr(input.subject, MAX_LEN.subject),
    sourceName: sanitizeStr(input.sourceName, MAX_LEN.mcqSourceName),
    totalCount: boundedQuestions.length,
    answeredCount,
    lastPracticeScore: input.lastPracticeScore ?? -1,
    lastPracticeTotal: input.lastPracticeTotal ?? 0,
  };

  try {
    const batchWrite = writeBatch(db);
    const ts = serverTimestamp();
    const metaRef = doc(db, 'users', uid, 'mcqDecks', id);
    const payloadRef = doc(db, 'users', uid, 'mcqDecks', id, 'payload', 'questions');

    if (input.id) {
      batchWrite.update(metaRef, {
        title: metaClean.title,
        subject: metaClean.subject,
        sourceName: metaClean.sourceName,
        totalCount: metaClean.totalCount,
        answeredCount: metaClean.answeredCount,
        lastPracticeScore: metaClean.lastPracticeScore,
        lastPracticeTotal: metaClean.lastPracticeTotal,
        updatedAt: ts,
      });
      batchWrite.update(payloadRef, {
        questionsJson,
        updatedAt: ts,
      });
    } else {
      batchWrite.set(metaRef, { ...metaClean, createdAt: ts, updatedAt: ts });
      batchWrite.set(payloadRef, {
        ownerId: uid,
        deckId: id,
        questionsJson,
        createdAt: ts,
        updatedAt: ts,
      });
    }

    await batchWrite.commit();
    return { id, ...metaClean };
  } catch (error) {
    handleFirestoreError(error, input.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function updateMcqDeckMeta(
  uid: string,
  deckId: string,
  patch: Partial<Pick<McqDeckMeta, 'title' | 'subject' | 'lastPracticeScore' | 'lastPracticeTotal'>>
): Promise<void> {
  const path = `users/${uid}/mcqDecks/${deckId}`;
  try {
    const cleanPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.title !== undefined) cleanPatch.title = sanitizeStr(patch.title, MAX_LEN.title) || 'Untitled MCQ Deck';
    if (patch.subject !== undefined) cleanPatch.subject = sanitizeStr(patch.subject, MAX_LEN.subject);
    if (patch.lastPracticeScore !== undefined) cleanPatch.lastPracticeScore = Math.max(-1, Math.min(1000, Math.floor(patch.lastPracticeScore)));
    if (patch.lastPracticeTotal !== undefined) cleanPatch.lastPracticeTotal = Math.max(0, Math.min(1000, Math.floor(patch.lastPracticeTotal)));
    await updateDoc(doc(db, 'users', uid, 'mcqDecks', deckId), cleanPatch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMcqDeck(uid: string, deckId: string): Promise<void> {
  const path = `users/${uid}/mcqDecks/${deckId}`;
  try {
    const batchWrite = writeBatch(db);
    batchWrite.delete(doc(db, 'users', uid, 'mcqDecks', deckId, 'payload', 'questions'));
    batchWrite.delete(doc(db, 'users', uid, 'mcqDecks', deckId));
    await batchWrite.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

