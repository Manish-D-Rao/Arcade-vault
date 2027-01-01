/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  BookOpen,
  Briefcase,
  Calendar,
  Code2,
  Flame,
  FolderOpen,
  Gamepad2,
  Home,
  ListChecks,
  LogOut,
  Menu,
  Palette,
  Plus,
  Search,
  Share2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ArcadeStartScreen } from './components/ArcadeStartScreen';
import { BlockReaderModal } from './components/BlockReaderModal';
import { FilePreviewModal } from './components/FilePreviewModal';
import { FlashcardQuizModal } from './components/FlashcardQuizModal';
import { GlobalSearchModal, type GlobalSearchSelection } from './components/GlobalSearchModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { QuickAddModal } from './components/QuickAddModal';
import { stopAnyActiveDictation } from './hooks/useSpeechToText';
import { sfx } from './lib/audioFx';
import { formatCodeSnippet } from './lib/codeFormatter';
import type { LabBatch } from './data/sem6Data';
import {
  deleteCloudFileChunks,
  deleteFileFolder,
  deleteFileFolderCascade,
  deleteFileRecord,
  deleteFunItem,
  deleteInterviewItem,
  deleteLabProgram,
  deleteMcqDeck,
  deleteNoteItem,
  deleteTimetableEntry,
  ensureUserProfile,
  importSem6Timetable,
  loadAllInventory,
  loadCloudFilesAndFolders,
  loadMcqDeckQuestions,
  makeFileDocId,
  moveFileToFolder,
  saveCloudFileChunks,
  saveFileFolder,
  saveFileRecord,
  saveFunItem,
  saveInterviewItem,
  saveLabProgram,
  saveMcqDeck,
  saveNoteItem,
  saveTimetableEntry,
  seedStarterPack,
  subscribeCloudFilesAndFolders,
  updateMcqDeckMeta,
  updateNoteMastery,
  updateProfileProgress,
} from './lib/db';
import {
  blobToBase64Chunks,
  classifyUploadedFile,
  deleteFileBlob,
  stripExtension,
} from './lib/fileVault';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db, signInWithGoogle, signOutUser } from './lib/firebase';
import {
  computeRank,
  getDailyQuests,
  MAX_LEN,
  THEMES,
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
  type NavTab,
  type NoteItem,
  type ReaderItem,
  type RecentVisitItem,
  type RecentVisitKind,
  type ThemeId,
  type TimetableEntry,
  type UserProfile,
  type XpToast,
} from './types';
import { FilesView } from './views/FilesView';
import { FunCornerView } from './views/FunCornerView';
import { HomeView } from './views/HomeView';
import { InterviewsView } from './views/InterviewsView';
import { LabsView } from './views/LabsView';
import { McqStudioView } from './views/McqStudioView';
import { NotesView } from './views/NotesView';
import { TimetableView } from './views/TimetableView';
import HERO_ART_URL from './assets/images/arcade_hero_splash_1798729704762.jpg';
import AVATAR_ART_URL from './assets/images/arcade_avatar_emblem_1798729705871.jpg';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'timetable', label: 'Timetable', icon: Calendar },
  { id: 'labs', label: 'Lab Vault', icon: Code2 },
  { id: 'notes', label: 'Notes & Cards', icon: BookOpen },
  { id: 'mcqs', label: 'MCQ Studio', icon: ListChecks },
  { id: 'interviews', label: 'Interview Prep', icon: Briefcase },
  { id: 'files', label: 'Files & Papers', icon: FolderOpen },
  { id: 'fun', label: 'Fun Corner', icon: Gamepad2 },
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [avatarImgFailed, setAvatarImgFailed] = useState(false);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [timetable, setTimetable] = useState<TimetableEntry[]>([]);
  const [labs, setLabs] = useState<LabProgram[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [mcqDecks, setMcqDecks] = useState<McqDeckMeta[]>([]);
  const [interviews, setInterviews] = useState<InterviewItem[]>([]);
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [fileFolders, setFileFolders] = useState<FileFolder[]>([]);
  const [funItems, setFunItems] = useState<FunItem[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [loadingStarter, setLoadingStarter] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [introPhase, setIntroPhase] = useState<'idle' | 'entering' | 'done'>('idle');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [focusLabId, setFocusLabId] = useState<string | null>(null);
  const [focusFolderTarget, setFocusFolderTarget] = useState<{ folderId: string; nonce: number } | null>(null);
  const [mcqJumpTarget, setMcqJumpTarget] = useState<{ deckId: string; questionIdx?: number; nonce: number } | null>(null);
  const [quizOpen, setQuizOpen] = useState(false);
  const [readerState, setReaderState] = useState<{ item: ReaderItem; autoListen: boolean } | null>(null);
  const [previewFileId, setPreviewFileId] = useState<string | null>(null);
  const activePreviewFile = useMemo(
    () => (previewFileId ? files.find((f) => f.id === previewFileId) ?? null : null),
    [previewFileId, files]
  );
  const [recentVisits, setRecentVisits] = useState<RecentVisitItem[]>([]);
  const [sfxMuted, setSfxMuted] = useState<boolean>(() => sfx.isMuted());
  const [toasts, setToasts] = useState<XpToast[]>([]);

  const pushToast = useCallback((message: string, xp?: number, accent: XpToast['accent'] = 'primary') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, message, xp, accent }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);



  const [readOnlyViewUid] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('view');
  });

  const recentStorageKey = useMemo(() => {
    if (readOnlyViewUid) return `arcadevault_recent_view_${readOnlyViewUid}`;
    if (user?.uid) return `arcadevault_recent_${user.uid}`;
    return null;
  }, [readOnlyViewUid, user?.uid]);

  useEffect(() => {
    if (!recentStorageKey) {
      setRecentVisits([]);
      return;
    }
    try {
      const raw = window.localStorage.getItem(recentStorageKey);
      if (!raw) {
        setRecentVisits([]);
        return;
      }
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        setRecentVisits(
          parsed
            .filter(
              (item): item is RecentVisitItem =>
                Boolean(item) &&
                typeof item === 'object' &&
                typeof (item as RecentVisitItem).kind === 'string' &&
                typeof (item as RecentVisitItem).itemId === 'string' &&
                typeof (item as RecentVisitItem).title === 'string'
            )
            .slice(0, 8)
        );
      }
    } catch {
      setRecentVisits([]);
    }
  }, [recentStorageKey]);

  const recordRecentVisit = useCallback(
    (entry: Omit<RecentVisitItem, 'visitedAt'>) => {
      if (!recentStorageKey || !entry.title.trim()) return;
      const stamped: RecentVisitItem = { ...entry, visitedAt: Date.now() };
      setRecentVisits((prev) => {
        const key = `${stamped.kind}:${stamped.itemId}`;
        const next = [stamped, ...prev.filter((p) => `${p.kind}:${p.itemId}` !== key)].slice(0, 8);
        try {
          window.localStorage.setItem(recentStorageKey, JSON.stringify(next));
        } catch {
          // ignore storage quota errors
        }
        return next;
      });
    },
    [recentStorageKey]
  );

  const removeRecentVisit = useCallback(
    (kind: RecentVisitKind, itemId: string) => {
      if (!recentStorageKey) return;
      setRecentVisits((prev) => {
        const next = prev.filter((p) => !(p.kind === kind && p.itemId === itemId));
        try {
          window.localStorage.setItem(recentStorageKey, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    },
    [recentStorageKey]
  );

  const handleClearRecentVisits = useCallback(() => {
    setRecentVisits([]);
    if (recentStorageKey) {
      try {
        window.localStorage.removeItem(recentStorageKey);
      } catch {
        // ignore
      }
    }
  }, [recentStorageKey]);

  useEffect(() => {
    if (!readOnlyViewUid) return;
    setLoadingData(true);
    Promise.all([
      getDoc(doc(db, 'users', readOnlyViewUid)).then((snap) => (snap.exists() ? (snap.data() as UserProfile) : null)),
      loadAllInventory(readOnlyViewUid),
    ])
      .then(([prof, inv]) => {
        if (prof) {
          setProfile(prof);
        } else {
          setProfile({
            ownerId: readOnlyViewUid,
            displayName: 'Shared Vault Owner',
            xp: 500,
            level: 3,
            streakCount: 7,
            lastActiveDate: '2026-12-31',
            dailyQuestDate: '2026-12-31',
            completedQuestIds: [],
            dailyXpEarned: 0,
            activeTheme: 'arcade',
            bestSnakeScore: 0,
            bestMemoryMoves: 0,
            starterPackLoaded: true,
          });
        }
        setTimetable(inv.timetable);
        setLabs(inv.labs);
        setNotes(inv.notes);
        setMcqDecks(inv.mcqDecks);
        setInterviews(inv.interviews);
        setFiles(inv.files);
        setFileFolders(inv.fileFolders);
        setFunItems(inv.funItems);
        setIntroPhase('done');
      })
      .finally(() => setLoadingData(false));
  }, [readOnlyViewUid]);

  // Apply unlockable theme to <html>
  useEffect(() => {
    const theme: ThemeId = profile?.activeTheme ?? 'arcade';
    document.documentElement.setAttribute('data-theme', theme);
  }, [profile?.activeTheme]);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Fetch user profile & inventory once authenticated
  const refreshUserData = useCallback(async (u: User) => {
    setLoadingData(true);
    try {
      const [prof, inv] = await Promise.all([
        ensureUserProfile(u.uid, u.displayName || u.email?.split('@')[0] || 'Player One'),
        loadAllInventory(u.uid),
      ]);
      setProfile(prof);
      setTimetable(inv.timetable);
      setLabs(inv.labs);
      setNotes(inv.notes);
      setMcqDecks(inv.mcqDecks);
      setInterviews(inv.interviews);
      setFiles(inv.files);
      setFileFolders(inv.fileFolders);
      setFunItems(inv.funItems);
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setProfile(null);
      setTimetable([]);
      setLabs([]);
      setNotes([]);
      setMcqDecks([]);
      setInterviews([]);
      setFiles([]);
      setFileFolders([]);
      setFunItems([]);
      setIntroPhase('idle');
      return;
    }
    void refreshUserData(user);
  }, [authReady, user, refreshUserData]);

  // Real-time cloud sync for Files & Papers across all open devices & shared views
  const liveFilesUid = readOnlyViewUid ?? (authReady && user ? user.uid : null);
  useEffect(() => {
    if (!liveFilesUid) return;
    return subscribeCloudFilesAndFolders(
      liveFilesUid,
      ({ files: liveFiles, fileFolders: liveFolders }) => {
        setFiles(liveFiles);
        setFileFolders(liveFolders);
      }
    );
  }, [liveFilesUid]);

  // Award XP, check Daily Quests & theme unlocks
  const awardXp = useCallback(
    async (baseXp: number, reason: string, questId?: string) => {
      if (!user || !profile) return;
      const quests = getDailyQuests(profile.dailyQuestDate);
      const matchingQuest = questId ? quests.find((q) => q.id === questId) : undefined;
      const questAlreadyDone = questId ? profile.completedQuestIds.includes(questId) : true;

      let totalGain = baseXp;
      let nextCompleted = profile.completedQuestIds;
      if (matchingQuest && !questAlreadyDone) {
        totalGain += matchingQuest.rewardXp;
        nextCompleted = [...profile.completedQuestIds, matchingQuest.id].slice(0, MAX_LEN.maxQuestIds);
      }

      const prevXp = profile.xp;
      const prevLevel = computeRank(prevXp).level;
      const nextXp = prevXp + totalGain;
      const nextLevel = computeRank(nextXp).level;
      const nextDaily = profile.dailyXpEarned + totalGain;

      const unlockedNow = THEMES.filter((t) => prevXp < t.minXp && nextXp >= t.minXp);

      setProfile((prev) =>
        prev
          ? { ...prev, xp: nextXp, level: nextLevel, dailyXpEarned: nextDaily, completedQuestIds: nextCompleted }
          : prev
      );

      if (nextLevel > prevLevel || unlockedNow.length > 0) {
        sfx.levelUp();
        pushToast(
          unlockedNow.length > 0
            ? `Unlocked theme: ${unlockedNow[0].name}!`
            : `Level ${nextLevel} reached!`,
          totalGain,
          'success'
        );
      } else {
        sfx.coin();
        pushToast(
          matchingQuest && !questAlreadyDone ? `${reason} · Quest cleared!` : reason,
          totalGain,
          'primary'
        );
      }

      await updateProfileProgress(user.uid, {
        xp: nextXp,
        level: nextLevel,
        dailyXpEarned: nextDaily,
        completedQuestIds: nextCompleted,
      });
    },
    [user, profile, pushToast]
  );

  const handleSwitchTheme = useCallback(
    async (themeId: ThemeId) => {
      if (!user || !profile) return;
      const themeDef = THEMES.find((t) => t.id === themeId);
      if (!themeDef || profile.xp < themeDef.minXp) return;
      setProfile((prev) => (prev ? { ...prev, activeTheme: themeId } : prev));
      document.documentElement.setAttribute('data-theme', themeId);
      sfx.flip();
      pushToast(`Switched to ${themeDef.name}`);
      await updateProfileProgress(user.uid, { activeTheme: themeId });
    },
    [user, profile, pushToast]
  );

  const cycleUnlockedTheme = () => {
    if (!profile) return;
    const unlocked = THEMES.filter((t) => profile.xp >= t.minXp);
    if (unlocked.length <= 1) {
      pushToast('Earn 150 XP to unlock Sunday Zine theme!', undefined, 'warn');
      return;
    }
    const idx = unlocked.findIndex((t) => t.id === profile.activeTheme);
    const next = unlocked[(idx + 1) % unlocked.length];
    void handleSwitchTheme(next.id);
  };

  // Global Search shortcut: Ctrl + K (or Cmd + K)
  useEffect(() => {
    if (!user || introPhase !== 'done') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, introPhase]);

  const openReaderWithHistory = useCallback(
    (item: ReaderItem, autoListen = false) => {
      setReaderState({ item, autoListen });
      recordRecentVisit({
        kind: item.source === 'note' ? 'note' : 'interview',
        itemId: item.id,
        title: item.title,
        subtitle: item.kicker,
        tab: item.source === 'note' ? 'notes' : 'interviews',
      });
    },
    [recordRecentVisit]
  );

  const openFilePreviewWithHistory = useCallback(
    (file: FileRecord) => {
      setPreviewFileId(file.id);
      recordRecentVisit({
        kind: 'file',
        itemId: file.id,
        title: file.title,
        subtitle: file.subject || file.kind,
        tab: 'files',
      });
    },
    [recordRecentVisit]
  );

  const handleSearchSelect = useCallback((sel: GlobalSearchSelection) => {
    stopAnyActiveDictation();
    setMobileMenuOpen(false);

    switch (sel.kind) {
      case 'lab':
        setActiveTab('labs');
        setFocusLabId(sel.item.id);
        recordRecentVisit({
          kind: 'lab',
          itemId: sel.item.id,
          title: sel.item.title,
          subtitle: `${sel.item.language}${sel.item.subject ? ` · ${sel.item.subject}` : ''}`,
          tab: 'labs',
        });
        break;
      case 'note':
        setActiveTab('notes');
        openReaderWithHistory(
          {
            id: sel.item.id,
            source: 'note',
            title: sel.item.title,
            kicker: sel.item.subject || (sel.item.isFlashcard ? 'Flashcard' : 'Note'),
            text: sel.item.isFlashcard && sel.item.question
              ? `${sel.item.question}\n\n${sel.item.answer || sel.item.content}`
              : sel.item.content,
            tags: sel.item.tags,
          },
          false
        );
        break;
      case 'mcqDeck':
        setActiveTab('mcqs');
        setMcqJumpTarget({ deckId: sel.deck.id, questionIdx: 0, nonce: Date.now() });
        recordRecentVisit({
          kind: 'mcq',
          itemId: sel.deck.id,
          title: sel.deck.title,
          subtitle: sel.deck.subject || `${sel.deck.totalCount} questions`,
          tab: 'mcqs',
        });
        break;
      case 'mcqQuestion':
        setActiveTab('mcqs');
        setMcqJumpTarget({ deckId: sel.deck.id, questionIdx: sel.questionIdx, nonce: Date.now() });
        recordRecentVisit({
          kind: 'mcq',
          itemId: sel.deck.id,
          title: sel.deck.title,
          subtitle: sel.deck.subject || `${sel.deck.totalCount} questions`,
          tab: 'mcqs',
        });
        break;
      case 'interview':
        setActiveTab('interviews');
        openReaderWithHistory(
          {
            id: sel.item.id,
            source: 'interview',
            title: sel.item.title,
            kicker: `${sel.item.category} · ${sel.item.difficulty}`,
            text: sel.item.approach || 'No approach notes added yet.',
            tags: sel.item.tags,
            link: sel.item.link || undefined,
          },
          false
        );
        break;
      case 'file':
        setActiveTab('files');
        openFilePreviewWithHistory(sel.item);
        break;
      case 'timetable':
        setActiveTab('timetable');
        recordRecentVisit({
          kind: 'tab',
          itemId: 'timetable',
          title: 'Timetable',
          subtitle: 'Weekly schedule',
          tab: 'timetable',
        });
        break;
    }
  }, [openFilePreviewWithHistory, openReaderWithHistory, recordRecentVisit]);

  const handleNavigate = (tab: NavTab) => {
    stopAnyActiveDictation();
    setActiveTab(tab);
    setMobileMenuOpen(false);
    if (tab !== 'home') {
      const navLabel = NAV_ITEMS.find((n) => n.id === tab)?.label ?? tab;
      recordRecentVisit({
        kind: 'tab',
        itemId: tab,
        title: navLabel,
        subtitle: 'Section',
        tab,
      });
    }
  };

  const handleOpenRecentVisit = (visit: RecentVisitItem) => {
    stopAnyActiveDictation();
    setMobileMenuOpen(false);
    if (visit.kind === 'folder') {
      setActiveTab('files');
      setFocusFolderTarget({ folderId: visit.itemId, nonce: Date.now() });
      recordRecentVisit({
        kind: visit.kind,
        itemId: visit.itemId,
        title: visit.title,
        subtitle: visit.subtitle,
        tab: visit.tab,
      });
      return;
    }
    if (visit.kind === 'file') {
      const match = files.find((f) => f.id === visit.itemId);
      setActiveTab('files');
      if (match) {
        if (match.storageKey) {
          openFilePreviewWithHistory(match);
        } else if (match.externalUrl) {
          window.open(match.externalUrl, '_blank', 'noopener,noreferrer');
          recordRecentVisit({
            kind: 'file',
            itemId: match.id,
            title: match.title,
            subtitle: match.subject || 'External Link',
            tab: 'files',
          });
        }
      }
      return;
    }
    if (visit.kind === 'lab') {
      setActiveTab('labs');
      setFocusLabId(visit.itemId);
      recordRecentVisit({
        kind: visit.kind,
        itemId: visit.itemId,
        title: visit.title,
        subtitle: visit.subtitle,
        tab: visit.tab,
      });
      return;
    }
    if (visit.kind === 'note') {
      const match = notes.find((n) => n.id === visit.itemId);
      setActiveTab('notes');
      if (match) {
        openReaderWithHistory(
          {
            id: match.id,
            source: 'note',
            title: match.title,
            kicker: match.subject || (match.isFlashcard ? 'Flashcard' : 'Note'),
            text: match.isFlashcard && match.question
              ? `${match.question}\n\n${match.answer || match.content}`
              : match.content,
            tags: match.tags,
          },
          false
        );
      }
      return;
    }
    if (visit.kind === 'interview') {
      const match = interviews.find((i) => i.id === visit.itemId);
      setActiveTab('interviews');
      if (match) {
        openReaderWithHistory(
          {
            id: match.id,
            source: 'interview',
            title: match.title,
            kicker: `${match.category} · ${match.difficulty}`,
            text: match.approach || 'No approach notes added yet.',
            tags: match.tags,
            link: match.link || undefined,
          },
          false
        );
      }
      return;
    }
    if (visit.kind === 'mcq') {
      setActiveTab('mcqs');
      setMcqJumpTarget({ deckId: visit.itemId, questionIdx: 0, nonce: Date.now() });
      recordRecentVisit({
        kind: visit.kind,
        itemId: visit.itemId,
        title: visit.title,
        subtitle: visit.subtitle,
        tab: visit.tab,
      });
      return;
    }
    handleNavigate(visit.tab);
  };

  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setAuthError(`Domain "${host}" is not authorized in Firebase Auth. Add it under Authentication → Settings → Authorized domains.`);
      } else {
        setAuthError('Google Sign-In was cancelled or blocked. Try again.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleLoadStarterPack = async (batch: LabBatch) => {
    if (!user || !profile) return;
    setLoadingStarter(true);
    try {
      await seedStarterPack(user.uid, profile, batch);
      await refreshUserData(user);
      sfx.levelUp();
      pushToast(`Loaded Sem 6 pack (Batch ${batch})!`, 40, 'success');
    } finally {
      setLoadingStarter(false);
    }
  };

  const handleImportSem6Timetable = async (batch: LabBatch) => {
    if (!user) return;
    await importSem6Timetable(user.uid, batch);
    await refreshUserData(user);
    sfx.coin();
    pushToast(`Imported Sem VI timetable (Batch ${batch})`, 10, 'success');
  };

  /* ---------- Inventory Handlers ---------- */

  const handleSaveTimetable = async (input: {
    id?: string;
    day: DayOfWeek;
    startTime: string;
    endTime: string;
    subject: string;
    room: string;
    instructor: string;
    kind: ClassKind;
  }) => {
    if (!user) return;
    const saved = await saveTimetableEntry(user.uid, input);
    setTimetable((prev) =>
      input.id ? prev.map((t) => (t.id === saved.id ? saved : t)) : [saved, ...prev]
    );
    await awardXp(input.id ? 5 : 10, input.id ? 'Class updated' : 'Class added');
  };

  const handleDeleteTimetable = async (id: string) => {
    if (!user) return;
    await deleteTimetableEntry(user.uid, id);
    setTimetable((prev) => prev.filter((t) => t.id !== id));
    pushToast('Removed class slot');
  };

  const handleSaveLab = async (input: {
    id?: string;
    title: string;
    subject: string;
    experimentNo: string;
    language: LabLanguage;
    code: string;
    notes: string;
    tags: string[];
    status: LabStatus;
  }): Promise<LabProgram> => {
    if (!user) throw new Error('Not signed in');
    const saved = await saveLabProgram(user.uid, input);
    setLabs((prev) =>
      input.id ? prev.map((l) => (l.id === saved.id ? saved : l)) : [saved, ...prev]
    );
    recordRecentVisit({
      kind: 'lab',
      itemId: saved.id,
      title: saved.title,
      subtitle: `${saved.language}${saved.subject ? ` · ${saved.subject}` : ''}`,
      tab: 'labs',
    });
    await awardXp(saved.status === 'Viva Ready' ? 20 : 12, input.id ? 'Lab saved' : 'Lab added', 'q_lab_save');
    return saved;
  };

  const handleDeleteLab = async (id: string) => {
    if (!user) return;
    await deleteLabProgram(user.uid, id);
    setLabs((prev) => prev.filter((l) => l.id !== id));
    removeRecentVisit('lab', id);
    pushToast('Removed lab program');
  };

  const handleSaveNote = async (input: {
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
  }): Promise<NoteItem> => {
    if (!user) throw new Error('Not signed in');
    const saved = await saveNoteItem(user.uid, input);
    setNotes((prev) =>
      input.id ? prev.map((n) => (n.id === saved.id ? saved : n)) : [saved, ...prev]
    );
    recordRecentVisit({
      kind: 'note',
      itemId: saved.id,
      title: saved.title,
      subtitle: saved.subject || (saved.isFlashcard ? 'Flashcard' : 'Note'),
      tab: 'notes',
    });
    await awardXp(input.id ? 6 : 12, input.id ? 'Note updated' : 'Note saved');
    return saved;
  };

  const handleDeleteNote = async (id: string) => {
    if (!user) return;
    await deleteNoteItem(user.uid, id);
    setNotes((prev) => prev.filter((n) => n.id !== id));
    removeRecentVisit('note', id);
    pushToast('Removed note');
  };

  const handleCardMastered = async (card: NoteItem) => {
    if (!user) return;
    const nextMastery = Math.min(3, card.mastery + 1);
    setNotes((prev) =>
      prev.map((n) =>
        n.id === card.id
          ? { ...n, mastery: nextMastery, lastReviewedAt: new Date().toISOString().slice(0, 10) }
          : n
      )
    );
    await updateNoteMastery(user.uid, card.id, nextMastery);
    await awardXp(10, 'Flashcard cleared');
  };

  const handleLoadMcqQuestions = async (deckId: string): Promise<McqQuestion[]> => {
    const targetUid = readOnlyViewUid ?? user?.uid;
    if (!targetUid) return [];
    const deck = mcqDecks.find((d) => d.id === deckId);
    if (deck) {
      recordRecentVisit({
        kind: 'mcq',
        itemId: deck.id,
        title: deck.title,
        subtitle: deck.subject || `${deck.totalCount} questions`,
        tab: 'mcqs',
      });
    }
    return loadMcqDeckQuestions(targetUid, deckId);
  };

  const handleSaveMcqDeck = async (input: {
    id?: string;
    title: string;
    subject: string;
    sourceName: string;
    questions: McqQuestion[];
    lastPracticeScore?: number;
    lastPracticeTotal?: number;
  }): Promise<McqDeckMeta> => {
    if (!user) throw new Error('Not signed in');
    const saved = await saveMcqDeck(user.uid, input);
    setMcqDecks((prev) =>
      input.id ? prev.map((d) => (d.id === saved.id ? saved : d)) : [saved, ...prev]
    );
    recordRecentVisit({
      kind: 'mcq',
      itemId: saved.id,
      title: saved.title,
      subtitle: saved.subject || `${saved.totalCount} questions`,
      tab: 'mcqs',
    });
    if (!input.id) {
      await awardXp(20, `Saved MCQ deck: ${saved.title.slice(0, 24)}`);
    } else {
      pushToast('Updated MCQ deck');
    }
    return saved;
  };

  const handleSaveMcqPracticeScore = async (deckId: string, score: number, total: number) => {
    if (!user) return;
    setMcqDecks((prev) =>
      prev.map((d) =>
        d.id === deckId ? { ...d, lastPracticeScore: score, lastPracticeTotal: total } : d
      )
    );
    await updateMcqDeckMeta(user.uid, deckId, {
      lastPracticeScore: score,
      lastPracticeTotal: total,
    });
    await awardXp(10, `MCQ round: ${score}/${total}`);
  };

  const handleDeleteMcqDeck = async (deckId: string) => {
    if (!user) return;
    await deleteMcqDeck(user.uid, deckId);
    setMcqDecks((prev) => prev.filter((d) => d.id !== deckId));
    removeRecentVisit('mcq', deckId);
    pushToast('Deleted MCQ deck');
  };

  const handleSaveInterview = async (input: {
    id?: string;
    title: string;
    category: InterviewCategory;
    difficulty: InterviewDifficulty;
    status: InterviewStatus;
    approach: string;
    link: string;
    tags: string[];
  }): Promise<InterviewItem> => {
    if (!user) throw new Error('Not signed in');
    const saved = await saveInterviewItem(user.uid, input);
    setInterviews((prev) =>
      input.id ? prev.map((i) => (i.id === saved.id ? saved : i)) : [saved, ...prev]
    );
    recordRecentVisit({
      kind: 'interview',
      itemId: saved.id,
      title: saved.title,
      subtitle: `${saved.category} · ${saved.difficulty}`,
      tab: 'interviews',
    });
    await awardXp(15, input.id ? 'Topic updated' : 'Topic added', 'q_interview');
    return saved;
  };

  const handleDeleteInterview = async (id: string) => {
    if (!user) return;
    await deleteInterviewItem(user.uid, id);
    setInterviews((prev) => prev.filter((i) => i.id !== id));
    removeRecentVisit('interview', id);
    pushToast('Removed interview topic');
  };

  const handleSaveFileMeta = async (input: {
    id?: string;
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
  }): Promise<FileRecord> => {
    if (!user) throw new Error('Not signed in');
    const saved = await saveFileRecord(user.uid, input);
    setFiles((prev) =>
      input.id ? prev.map((f) => (f.id === saved.id ? saved : f)) : [saved, ...prev]
    );
    if (!input.id) {
      await awardXp(10, 'Resource saved', 'q_upload');
    } else {
      pushToast('Updated file details');
    }
    return saved;
  };

  const handleUploadFiles = async (
    fileList: File[],
    defaultSubject: string,
    defaultTags: string[],
    targetFolderId = ''
  ) => {
    if (!user) return;
    let importedCode = 0;
    let importedNotes = 0;
    let storedBinary = 0;

    for (const file of fileList) {
      const classified = classifyUploadedFile(file);
      const baseTitle = stripExtension(file.name) || file.name;

      if (classified.route === 'code' && 'language' in classified) {
        const text = await file.text();
        const formatted = formatCodeSnippet(text.slice(0, MAX_LEN.code), classified.language, 2);
        const saved = await saveLabProgram(user.uid, {
          title: baseTitle,
          subject: defaultSubject || 'Uploaded Lab',
          experimentNo: '',
          language: classified.language,
          code: formatted,
          notes: `Uploaded from ${file.name}`,
          tags: defaultTags.length > 0 ? defaultTags : [classified.language.toLowerCase()],
          status: 'Draft',
        });
        setLabs((prev) => [saved, ...prev]);
        importedCode++;
      } else if (classified.route === 'text') {
        const text = await file.text();
        const saved = await saveNoteItem(user.uid, {
          title: baseTitle,
          subject: defaultSubject || 'Uploaded Note',
          content: text.slice(0, MAX_LEN.noteContent),
          tags: defaultTags.length > 0 ? defaultTags : ['uploaded'],
          isFlashcard: false,
          question: '',
          answer: '',
        });
        setNotes((prev) => [saved, ...prev]);
        importedNotes++;
      } else {
        let chunks: string[] = [];
        try {
          chunks = await blobToBase64Chunks(file);
        } catch (err) {
          pushToast(err instanceof Error ? err.message : `Could not upload ${file.name}`, undefined, 'warn');
          continue;
        }
        const fileId = makeFileDocId();
        try {
          await saveCloudFileChunks(user.uid, fileId, chunks);
          const saved = await saveFileRecord(user.uid, {
            id: fileId,
            mode: 'create',
            title: baseTitle,
            fileName: file.name,
            mimeType: file.type || (classified.kind === 'PDF' ? 'application/pdf' : 'application/octet-stream'),
            kind: classified.kind,
            sizeBytes: file.size,
            subject: defaultSubject,
            notes: '',
            tags: defaultTags,
            externalUrl: '',
            storageKey: '',
            folderId: targetFolderId,
            chunkCount: chunks.length,
          });
          setFiles((prev) => [saved, ...prev.filter((f) => f.id !== saved.id)]);
          storedBinary++;
        } catch (err) {
          await deleteCloudFileChunks(user.uid, fileId).catch(() => undefined);
          pushToast(err instanceof Error ? err.message : `Failed to upload ${file.name} to database`, undefined, 'warn');
          continue;
        }
      }
    }

    const parts: string[] = [];
    if (storedBinary > 0) parts.push(`${storedBinary} file${storedBinary > 1 ? 's' : ''}`);
    if (importedCode > 0) parts.push(`${importedCode} lab${importedCode > 1 ? 's' : ''} routed to Lab Vault`);
    if (importedNotes > 0) parts.push(`${importedNotes} note${importedNotes > 1 ? 's' : ''} routed to Notes`);
    if (parts.length > 0) {
      await awardXp(15, `Uploaded ${parts.join(', ')}`, 'q_upload');
    }
  };

  const handleReplaceFile = async (record: FileRecord, replacement: File) => {
    if (!user) throw new Error('Sign in first to sync files.');
    let chunks: string[] = [];
    try {
      chunks = await blobToBase64Chunks(replacement);
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Could not upload ${replacement.name}`;
      pushToast(msg, undefined, 'warn');
      throw new Error(msg);
    }
    const classified = classifyUploadedFile(replacement);
    if (record.storageKey) {
      await deleteFileBlob(record.storageKey).catch(() => undefined);
    }
    try {
      await saveCloudFileChunks(user.uid, record.id, chunks);
      const saved = await saveFileRecord(user.uid, {
        id: record.id,
        mode: 'update',
        title: record.title,
        fileName: replacement.name,
        mimeType: replacement.type || record.mimeType,
        kind: classified.kind === 'Code' || classified.kind === 'Text' ? record.kind : classified.kind,
        sizeBytes: replacement.size,
        subject: record.subject,
        notes: record.notes,
        tags: record.tags,
        externalUrl: record.externalUrl,
        storageKey: '',
        folderId: record.folderId ?? '',
        chunkCount: chunks.length,
      });
      setFiles((prev) => prev.map((f) => (f.id === saved.id ? saved : f)));
      setPreviewFileId(saved.id);
      pushToast(`Replaced ${replacement.name} globally in database`);
    } catch (err) {
      let msg = err instanceof Error ? err.message : `Failed to sync ${replacement.name} to database`;
      try {
        const parsed = JSON.parse(msg) as { error?: string };
        if (parsed.error) msg = parsed.error;
      } catch {
        // plain string
      }
      pushToast(msg, undefined, 'warn');
      throw new Error(msg);
    }
  };

  const handleRefreshFiles = async () => {
    const targetUid = readOnlyViewUid ?? user?.uid;
    if (!targetUid) return;
    const { files: freshFiles, fileFolders: freshFolders } = await loadCloudFilesAndFolders(targetUid);
    setFiles(freshFiles);
    setFileFolders(freshFolders);
    pushToast('Synced files from cloud');
  };

  const handleDeleteFile = async (record: FileRecord) => {
    if (!user) return;
    if (record.storageKey) {
      await deleteFileBlob(record.storageKey).catch(() => undefined);
    }
    await deleteFileRecord(user.uid, record.id);
    setFiles((prev) => prev.filter((f) => f.id !== record.id));
    removeRecentVisit('file', record.id);
    pushToast('Deleted file');
  };

  const handleSaveFolder = async (input: { id?: string; name: string; parentId?: string }): Promise<FileFolder> => {
    if (!user) throw new Error('Not signed in');
    const saved = await saveFileFolder(user.uid, input);
    setFileFolders((prev) => {
      const next = input.id ? prev.map((fld) => (fld.id === saved.id ? saved : fld)) : [...prev, saved];
      return next.sort((a, b) => a.name.localeCompare(b.name));
    });
    pushToast(input.id ? `Renamed folder to "${saved.name}"` : `Created folder "${saved.name}"`);
    return saved;
  };

  const handleDeleteFolder = async (folder: FileFolder, mode: 'move' | 'cascade' = 'move') => {
    if (!user) return;
    if (mode === 'cascade') {
      const folderSet = new Set<string>([folder.id]);
      let added = true;
      while (added) {
        added = false;
        for (const f of fileFolders) {
          if (f.parentId && folderSet.has(f.parentId) && !folderSet.has(f.id)) {
            folderSet.add(f.id);
            added = true;
          }
        }
      }
      const folderIdsToDelete = Array.from(folderSet);
      const filesToDelete = files.filter((f) => f.folderId && folderSet.has(f.folderId));
      await Promise.all(
        filesToDelete
          .filter((f) => f.storageKey)
          .map((f) => deleteFileBlob(f.storageKey).catch(() => undefined))
      );
      await deleteFileFolderCascade(
        user.uid,
        folderIdsToDelete,
        filesToDelete.map((f) => f.id)
      );
      const fileIdSet = new Set(filesToDelete.map((f) => f.id));
      setFileFolders((prev) => prev.filter((f) => !folderSet.has(f.id)));
      setFiles((prev) => prev.filter((f) => !fileIdSet.has(f.id)));
      folderIdsToDelete.forEach((fid) => removeRecentVisit('folder', fid));
      filesToDelete.forEach((f) => removeRecentVisit('file', f.id));
      pushToast(
        filesToDelete.length > 0
          ? `Permanently deleted "${folder.name}" and ${filesToDelete.length} file${filesToDelete.length === 1 ? '' : 's'}`
          : `Permanently deleted folder "${folder.name}"`
      );
      return;
    }

    const childFolderIds = fileFolders.filter((f) => f.parentId === folder.id).map((f) => f.id);
    const childFileIds = files.filter((f) => (f.folderId || '') === folder.id).map((f) => f.id);
    const fallbackParentId = folder.parentId || '';
    await deleteFileFolder(user.uid, folder.id, fallbackParentId, childFolderIds, childFileIds);
    setFileFolders((prev) =>
      prev
        .filter((f) => f.id !== folder.id)
        .map((f) => (f.parentId === folder.id ? { ...f, parentId: fallbackParentId } : f))
    );
    setFiles((prev) =>
      prev.map((f) => ((f.folderId || '') === folder.id ? { ...f, folderId: fallbackParentId } : f))
    );
    removeRecentVisit('folder', folder.id);
    pushToast(`Deleted folder "${folder.name}" (contents moved up)`);
  };

  const handleMoveFile = async (file: FileRecord, targetFolderId: string) => {
    if (!user) return;
    await moveFileToFolder(user.uid, file.id, targetFolderId);
    setFiles((prev) => prev.map((f) => (f.id === file.id ? { ...f, folderId: targetFolderId } : f)));
    const destName = targetFolderId
      ? fileFolders.find((fld) => fld.id === targetFolderId)?.name ?? 'folder'
      : 'Vault Root';
    pushToast(`Moved "${file.title}" to ${destName}`);
  };

  const handleSaveFunItem = async (input: {
    id?: string;
    title: string;
    kind: FunKind;
    content: string;
    url: string;
    storageKey?: string;
    tag: string;
  }): Promise<FunItem> => {
    if (!user) throw new Error('Not signed in');
    const saved = await saveFunItem(user.uid, input);
    setFunItems((prev) =>
      input.id ? prev.map((f) => (f.id === saved.id ? saved : f)) : [saved, ...prev]
    );
    pushToast(input.id ? 'Updated stash item' : 'Added to Fun Corner');
    return saved;
  };

  const handleDeleteFunItem = async (item: FunItem) => {
    if (!user) return;
    if (item.storageKey) {
      await deleteFileBlob(item.storageKey).catch(() => undefined);
    }
    await deleteFunItem(user.uid, item.id);
    setFunItems((prev) => prev.filter((f) => f.id !== item.id));
    pushToast('Removed item');
  };

  const handleSnakeScore = async (score: number) => {
    if (!user || !profile) return;
    const isNewBest = score > profile.bestSnakeScore;
    if (isNewBest) {
      setProfile((prev) => (prev ? { ...prev, bestSnakeScore: score } : prev));
      await updateProfileProgress(user.uid, { bestSnakeScore: score });
    }
    if (score >= 5) {
      await awardXp(isNewBest ? 10 : 0, isNewBest ? `New Snake best: ${score}` : 'Snake run cleared', 'q_snake');
    } else if (isNewBest && score > 0) {
      pushToast(`New Snake best: ${score}`, undefined, 'secondary');
    }
  };

  const handleMemoryComplete = async (moves: number) => {
    if (!user || !profile) return;
    const isNewBest = profile.bestMemoryMoves === 0 || moves < profile.bestMemoryMoves;
    if (isNewBest) {
      setProfile((prev) => (prev ? { ...prev, bestMemoryMoves: moves } : prev));
      await updateProfileProgress(user.uid, { bestMemoryMoves: moves });
      await awardXp(15, `New Memory Flip best: ${moves} moves`);
    } else {
      await awardXp(5, `Memory Flip cleared in ${moves} moves`);
    }
  };

  /* ---------- Loading Gate ---------- */

  if (!authReady && !readOnlyViewUid) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="comic-panel px-8 py-6 font-display text-2xl font-bold">
          Loading ArcadeVault...
        </div>
      </div>
    );
  }

  /* ---------- Sign-In Splash Screen ---------- */

  if (!user && !readOnlyViewUid) {
    return (
      <div className="min-h-screen flex items-center justify-center p-5 sm:p-8">
        <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="comic-panel overflow-hidden lg:col-span-7 relative min-h-[280px]">
            {!heroImgFailed ? (
              <img
                src={HERO_ART_URL}
                alt="Retro comic arcade college study desk with glowing monitor, notebooks, and joystick"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center p-8" style={{ backgroundColor: 'var(--bg-surface)' }}>
                <Gamepad2 className="w-20 h-20" style={{ color: 'var(--accent-primary)' }} />
              </div>
            )}
          </div>

          <div className="comic-panel p-7 sm:p-8 lg:col-span-5 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <h1 className="font-display text-4xl sm:text-5xl font-bold leading-none text-balance">
                ArcadeVault
              </h1>
              <p className="text-[15px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                Your playful comic-arcade college inventory. Keep your timetable, formatted lab programs, bite-sized notes with Read Aloud, interview prep, unlimited papers & images, and mini-games synced in one place.
              </p>
              <div className="space-y-2 text-sm pt-1" style={{ color: 'var(--text-main)' }}>
                <p>Boss-bar XP leveling & 6 unlockable Sem 6 themes</p>
                <p>One-bite 60-second reads + Surprise Me + Read Aloud</p>
                <p>Voice dictation built into every input & text box</p>
                <p>Drop PDFs, papers, code, text & images anytime</p>
              </div>
            </div>

            <div className="space-y-3">
              <button
                type="button"
                onClick={() => void handleSignIn()}
                disabled={signingIn}
                className="comic-btn comic-btn-primary w-full py-3.5 px-5 text-sm"
              >
                {signingIn ? 'Opening Google Sign-In...' : 'Sign in with Google'}
              </button>
              {authError && (
                <p className="text-xs font-semibold" style={{ color: 'var(--accent-danger)' }}>
                  {authError}
                </p>
              )}
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Private cloud sync across laptop and phone. No password needed.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ---------- Authenticated Workspace ---------- */

  const rank = computeRank(profile?.xp ?? 0);
  const currentTabTitle = NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? 'Home';

  return (
    <div className="min-h-screen flex flex-col">
      {readOnlyViewUid && (
        <div className="bg-amber-400 text-black px-4 py-2.5 text-center text-xs sm:text-sm font-bold flex items-center justify-between gap-3 sticky top-0 z-50 border-b-2 border-black">
          <span>👀 Viewing Shared ArcadeVault (Read-Only Mode) — {profile?.displayName || 'Shared Vault'}</span>
          <button
            type="button"
            onClick={() => {
              window.location.search = '';
            }}
            className="px-3 py-1 bg-black text-white rounded-md text-xs font-bold hover:bg-gray-800 cursor-pointer"
          >
            Create Your Own Vault
          </button>
        </div>
      )}
      <div className="flex-1 flex">

      {/* Start Screen & Enter Arcade Mode Launch Animation */}
      {introPhase !== 'done' && (
        <ArcadeStartScreen
          playerName={profile?.displayName ?? user?.displayName ?? 'Player One'}
          level={rank.level}
          xp={profile?.xp ?? 0}
          streak={profile?.streakCount ?? 0}
          onStartEntering={() => {
            setActiveTab('home');
            setIntroPhase('entering');
          }}
          onEntered={() => setIntroPhase('done')}
        />
      )}

      {/* Collapsible Left Navigation Drawer (closed by default on all screen sizes) */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex"
          style={{ backgroundColor: 'rgba(5,7,13,0.68)' }}
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="w-64 h-full p-4 flex flex-col justify-between border-r-2"
            style={{
              borderColor: 'var(--ink)',
              backgroundColor: 'var(--bg-panel)',
              boxShadow: '6px 0 0 0 var(--shadow-color)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-6">
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-9 h-9 rounded-lg border-2 overflow-hidden shrink-0"
                    style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-surface)' }}
                  >
                    {!avatarImgFailed ? (
                      <img
                        src={AVATAR_ART_URL}
                        alt="ArcadeVault mascot"
                        referrerPolicy="no-referrer"
                        onError={() => setAvatarImgFailed(true)}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Gamepad2 className="w-5 h-5 m-1.5" style={{ color: 'var(--accent-primary)' }} />
                    )}
                  </div>
                  <span className="font-display text-2xl font-bold whitespace-nowrap truncate">ArcadeVault</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="comic-btn comic-btn-secondary w-8 h-8 p-0 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <nav className="space-y-1.5">
                {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
                  const active = activeTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleNavigate(id)}
                      className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                        active ? 'border-2' : 'hover:opacity-85'
                      }`}
                      style={{
                        borderColor: active ? 'var(--ink)' : 'transparent',
                        backgroundColor: active ? 'var(--accent-primary)' : 'transparent',
                        color: active ? 'var(--text-on-accent)' : 'var(--text-main)',
                        boxShadow: active ? '3px 3px 0 0 var(--shadow-color)' : 'none',
                      }}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* Compact Player Footer */}
            <div className="space-y-3 pt-4 border-t-2" style={{ borderColor: 'var(--border-color)' }}>
              <div className="px-1 space-y-0.5">
                <p className="text-sm font-bold truncate">{profile?.displayName ?? user?.displayName ?? 'Player'}</p>
                <p className="text-xs font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  Lv {rank.level} · {profile?.xp ?? 0} XP
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={cycleUnlockedTheme}
                  title="Switch unlocked theme"
                  aria-label="Switch unlocked theme"
                  className="comic-btn comic-btn-secondary flex-1 py-1.5 text-xs"
                >
                  <Palette className="w-3.5 h-3.5" />
                  Theme
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const muted = sfx.toggleMute();
                    setSfxMuted(muted);
                  }}
                  aria-label={sfxMuted ? 'Unmute sound effects' : 'Mute sound effects'}
                  className="comic-btn comic-btn-secondary w-9 h-8 p-0"
                >
                  {sfxMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  aria-label="Sign out"
                  title="Sign out"
                  className="comic-btn comic-btn-secondary w-9 h-8 p-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Permanent Desktop Left Sidebar (always visible on lg+ screens, never hidden) */}
      <aside
        className="hidden lg:flex w-64 h-screen sticky top-0 p-4 flex-col justify-between border-r-2 shrink-0 z-40"
        style={{
          borderColor: 'var(--ink)',
          backgroundColor: 'var(--bg-panel)',
          boxShadow: '4px 0 0 0 var(--shadow-color)',
        }}
      >
        <div className="space-y-6">
          <div className="flex items-center gap-3 px-1">
            <div
              className="w-9 h-9 rounded-lg border-2 overflow-hidden shrink-0"
              style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-surface)' }}
            >
              {!avatarImgFailed ? (
                <img
                  src={AVATAR_ART_URL}
                  alt="ArcadeVault mascot"
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Gamepad2 className="w-5 h-5 m-1.5" style={{ color: 'var(--accent-primary)' }} />
              )}
            </div>
            <span className="font-display text-2xl font-bold whitespace-nowrap truncate">ArcadeVault</span>
          </div>

          <nav className="space-y-1.5">
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleNavigate(id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    active ? 'border-2' : 'hover:opacity-85'
                  }`}
                  style={{
                    borderColor: active ? 'var(--ink)' : 'transparent',
                    backgroundColor: active ? 'var(--accent-primary)' : 'transparent',
                    color: active ? 'var(--text-on-accent)' : 'var(--text-main)',
                    boxShadow: active ? '3px 3px 0 0 var(--shadow-color)' : 'none',
                  }}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Compact Player Footer */}
        <div className="space-y-3 pt-4 border-t-2" style={{ borderColor: 'var(--border-color)' }}>
          <div className="px-1 space-y-0.5">
            <p className="text-sm font-bold truncate">{profile?.displayName ?? user?.displayName ?? 'Player'}</p>
            <p className="text-xs font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
              Lv {rank.level} · {profile?.xp ?? 0} XP
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={cycleUnlockedTheme}
              title="Switch unlocked theme"
              aria-label="Switch unlocked theme"
              className="comic-btn comic-btn-secondary flex-1 py-1.5 text-xs"
            >
              <Palette className="w-3.5 h-3.5" />
              Theme
            </button>
            <button
              type="button"
              onClick={() => {
                const muted = sfx.toggleMute();
                setSfxMuted(muted);
              }}
              aria-label={sfxMuted ? 'Unmute sound effects' : 'Mute sound effects'}
              className="comic-btn comic-btn-secondary w-9 h-8 p-0"
            >
              {sfxMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              aria-label="Sign out"
              title="Sign out"
              className="comic-btn comic-btn-secondary w-9 h-8 p-0"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Single-Row Top Bar */}
        <header
          className="h-16 px-4 sm:px-6 flex items-center justify-between gap-4 border-b-2 sticky top-0 z-30"
          style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-panel)' }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="lg:hidden shrink-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="comic-btn comic-btn-secondary w-9 h-9 p-0"
              >
                <Menu className="w-4 h-4" />
              </button>
            </div>
            <h1 className="font-display text-2xl font-bold truncate whitespace-nowrap">{currentTabTitle}</h1>
          </div>

          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            {profile && (
              <button
                type="button"
                onClick={() => handleNavigate('home')}
                aria-label={`${profile.displayName}, Level ${rank.level}, ${profile.streakCount} day streak`}
                title={`${profile.displayName} · Level ${rank.level} · ${profile.streakCount} day streak`}
                className="flex items-center gap-2 text-xs sm:text-sm font-mono tabular-nums whitespace-nowrap shrink-0 cursor-pointer hover:opacity-80 transition-opacity"
              >
                <span className="inline-flex items-center gap-1 font-bold" style={{ color: profile.streakCount > 0 ? 'var(--accent-warn)' : 'var(--text-muted)' }}>
                  <Flame
                    className={`w-4 h-4 shrink-0 ${profile.streakCount > 0 ? 'flame-pulse' : ''}`}
                    style={{ fill: profile.streakCount > 0 ? 'currentColor' : 'none' }}
                  />
                  <span>{profile.streakCount}</span>
                </span>
                <span className="hidden sm:inline" style={{ color: 'var(--text-muted)' }}>·</span>
                <span className="hidden sm:inline font-semibold" style={{ color: 'var(--text-main)' }}>
                  Lv {rank.level}
                </span>
                <span className="hidden md:inline" style={{ color: 'var(--text-muted)' }}>·</span>
                <span className="hidden md:inline font-sans font-semibold max-w-[120px] truncate" style={{ color: 'var(--text-muted)' }}>
                  {profile.displayName}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Global search (Ctrl+K)"
              title="Search everything (Ctrl+K)"
              className="comic-btn comic-btn-secondary px-2.5 sm:px-3.5 py-2 text-xs sm:text-sm shrink-0"
            >
              <Search className="w-4 h-4" />
              <span className="hidden sm:inline">Search</span>
              <kbd
                className="hidden lg:inline-block ml-1 px-1.5 py-0.5 text-[10px] font-mono rounded border"
                style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-recessed)', color: 'var(--text-muted)' }}
              >
                Ctrl K
              </kbd>
            </button>

            {user && !readOnlyViewUid && (
              <button
                type="button"
                onClick={() => {
                  const shareUrl = `${window.location.origin}${window.location.pathname}?view=${user.uid}`;
                  void navigator.clipboard.writeText(shareUrl);
                  pushToast('Shareable vault link copied to clipboard!', undefined, 'success');
                }}
                className="comic-btn comic-btn-secondary px-3.5 py-2 text-xs sm:text-sm shrink-0"
                title="Copy shareable read-only link"
              >
                <Share2 className="w-4 h-4" />
                <span className="hidden sm:inline">Share</span>
              </button>
            )}

            <PWAInstallButton />

            <button
              type="button"
              onClick={() => setQuickAddOpen(true)}
              className="comic-btn comic-btn-primary px-4 py-2 text-xs sm:text-sm"
            >
              <Plus className="w-4 h-4" />
              Quick Add
            </button>
          </div>
        </header>

        {/* Content Viewport */}
        <main className={`flex-1 p-4 sm:p-6 lg:p-10 ${introPhase === 'entering' ? 'arcade-home-enter' : ''}`}>
          <div className="max-w-6xl mx-auto">
          {loadingData || !profile ? (
            <div className="max-w-6xl space-y-5">
              <div className="comic-panel h-32 animate-pulse" />
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="comic-panel h-52 animate-pulse" />
                <div className="comic-panel h-52 animate-pulse" />
              </div>
            </div>
          ) : activeTab === 'home' ? (
            <HomeView
              profile={profile}
              timetable={timetable}
              labs={labs}
              notes={notes}
              interviews={interviews}
              files={files}
              recentVisits={recentVisits}
              onNavigate={handleNavigate}
              onOpenRecentVisit={handleOpenRecentVisit}
              onClearRecentVisits={handleClearRecentVisits}
              onOpenReader={openReaderWithHistory}
              onSwitchTheme={(t) => void handleSwitchTheme(t)}
              onLoadStarterPack={handleLoadStarterPack}
              loadingStarter={loadingStarter}
            />
          ) : activeTab === 'timetable' ? (
            <TimetableView
              entries={timetable}
              onSave={handleSaveTimetable}
              onDelete={handleDeleteTimetable}
              onImportSem6={handleImportSem6Timetable}
            />
          ) : activeTab === 'labs' ? (
            <LabsView
              labs={labs}
              onSave={handleSaveLab}
              onDelete={handleDeleteLab}
              onToast={(msg) => pushToast(msg)}
              focusLabId={focusLabId}
            />
          ) : activeTab === 'notes' ? (
            <NotesView
              notes={notes}
              onSave={handleSaveNote}
              onDelete={handleDeleteNote}
              onOpenReader={openReaderWithHistory}
              onOpenQuiz={() => setQuizOpen(true)}
              onToast={(msg) => pushToast(msg)}
            />
          ) : activeTab === 'mcqs' ? (
            <McqStudioView
              decks={mcqDecks}
              onLoadDeckQuestions={handleLoadMcqQuestions}
              onSaveDeck={handleSaveMcqDeck}
              onSavePracticeScore={handleSaveMcqPracticeScore}
              onDeleteDeck={handleDeleteMcqDeck}
              onToast={(msg) => pushToast(msg)}
              jumpTarget={mcqJumpTarget}
            />
          ) : activeTab === 'interviews' ? (
            <InterviewsView
              items={interviews}
              onSave={handleSaveInterview}
              onDelete={handleDeleteInterview}
              onOpenReader={openReaderWithHistory}
            />
          ) : activeTab === 'files' ? (
            <FilesView
              files={files}
              folders={fileFolders}
              readOnly={Boolean(readOnlyViewUid)}
              onUploadFiles={handleUploadFiles}
              onSaveMeta={handleSaveFileMeta}
              onPreview={openFilePreviewWithHistory}
              onDelete={handleDeleteFile}
              onSaveFolder={handleSaveFolder}
              onDeleteFolder={handleDeleteFolder}
              onMoveFile={handleMoveFile}
              onRefreshFiles={handleRefreshFiles}
              focusFolder={focusFolderTarget}
              onFolderOpen={(folder, pathLabel) =>
                recordRecentVisit({
                  kind: 'folder',
                  itemId: folder.id,
                  title: folder.name,
                  subtitle: pathLabel,
                  tab: 'files',
                })
              }
              onExternalLinkVisit={(file) =>
                recordRecentVisit({
                  kind: 'file',
                  itemId: file.id,
                  title: file.title,
                  subtitle: file.subject || 'External Link',
                  tab: 'files',
                })
              }
            />
          ) : (
            <FunCornerView
              items={funItems}
              bestSnakeScore={profile.bestSnakeScore}
              bestMemoryMoves={profile.bestMemoryMoves}
              onSaveItem={handleSaveFunItem}
              onDeleteItem={handleDeleteFunItem}
              onSnakeScore={(score) => void handleSnakeScore(score)}
              onMemoryComplete={(moves) => void handleMemoryComplete(moves)}
            />
          )}
          </div>
        </main>

        <footer
          className="px-4 sm:px-6 py-3.5 border-t-2 text-center text-xs sm:text-sm font-medium"
          style={{
            borderColor: 'var(--border-color)',
            backgroundColor: 'var(--bg-panel)',
            color: 'var(--text-muted)',
          }}
        >
          Made for fun by{' '}
          <span className="font-display font-bold" style={{ color: 'var(--accent-primary)' }}>
            Manish
          </span>
        </footer>
      </div>

      {/* Modals */}
      <QuickAddModal
        open={quickAddOpen}
        defaultTab={activeTab}
        onClose={() => setQuickAddOpen(false)}
        onAddTimetable={handleSaveTimetable}
        onAddLab={async (v) => { await handleSaveLab(v); }}
        onAddNote={async (v) => { await handleSaveNote(v); }}
        onAddInterview={async (v) => { await handleSaveInterview(v); }}
        onAddFun={async (v) => { await handleSaveFunItem(v); }}
      />

      <BlockReaderModal
        item={readerState?.item ?? null}
        autoListen={readerState?.autoListen ?? false}
        onClose={() => setReaderState(null)}
        onMarkReviewed={(item) => {
          void awardXp(15, `Read "${item.title.slice(0, 28)}"`, 'q_read_one');
        }}
      />

      <FlashcardQuizModal
        open={quizOpen}
        cards={notes.filter((n) => n.isFlashcard)}
        onClose={() => setQuizOpen(false)}
        onCardMastered={(card) => void handleCardMastered(card)}
        onDeckComplete={() => void awardXp(10, 'Quiz deck completed!', 'q_flashcard')}
      />

      <FilePreviewModal
        file={activePreviewFile}
        readOnly={Boolean(readOnlyViewUid)}
        onClose={() => setPreviewFileId(null)}
        onReplace={handleReplaceFile}
        onDelete={handleDeleteFile}
      />

      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        labs={labs}
        notes={notes}
        mcqDecks={mcqDecks}
        interviews={interviews}
        files={files}
        timetable={timetable}
        onLoadDeckQuestions={handleLoadMcqQuestions}
        onSelect={handleSearchSelect}
      />



      {/* Floating XP / Status Toasts */}
      <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="comic-panel-sm px-4 py-2.5 flex items-center gap-3 text-xs font-semibold animate-toast-pop"
            style={{ backgroundColor: 'var(--bg-surface)' }}
          >
            <span>{t.message}</span>
            {t.xp !== undefined && t.xp > 0 && (
              <span className="font-mono font-bold tabular-nums" style={{ color: 'var(--accent-success)' }}>
                +{t.xp} XP
              </span>
            )}
          </div>
        ))}
      </div>
      </div>
    </div>
  );
}
