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
  Eye,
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
import { FlashcardQuizModal } from './components/FlashcardQuizModal';
import { GlobalSearchModal, type GlobalSearchSelection } from './components/GlobalSearchModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { QuickAddModal } from './components/QuickAddModal';
import { stopAnyActiveDictation } from './hooks/useSpeechToText';
import { sfx } from './lib/audioFx';
import { formatCodeSnippet } from './lib/codeFormatter';
import type { LabBatch } from './data/sem6Data';
import {
  loadAllInventory as loadLegacyAllInventory,
  loadMcqDeckQuestions as loadLegacyMcqQuestions,
} from './lib/db';
import {
  driveDeleteFileFolder,
  driveDeleteFileFolderCascade,
  driveDeleteFileRecord,
  driveDeleteFunItem,
  driveDeleteInterviewItem,
  driveDeleteLabProgram,
  driveDeleteMcqDeck,
  driveDeleteNoteItem,
  driveDeleteTimetableEntry,
  driveImportSem6Timetable,
  driveLoadMcqDeckQuestions,
  driveMoveFileToFolder,
  driveSaveFileFolder,
  driveSaveFileRecord,
  driveSaveFunItem,
  driveSaveInterviewItem,
  driveSaveLabProgram,
  driveSaveMcqDeck,
  driveSaveNoteItem,
  driveSaveTimetableEntry,
  driveSeedStarterPack,
  driveUpdateMcqDeckMeta,
  driveUpdateNoteMastery,
  driveUpdateProfileProgress,
  ensureVaultDriveFileId,
  getVaultDriveFileId,
  loadDriveVault,
  loadPublicDriveMcqQuestions,
  loadPublicDriveVault,
  refreshDriveFilesAndFolders,
  resetDriveVaultCache,
} from './lib/driveDb';
import {
  classifyUploadedFile,
  deleteFileBlob,
  formatBytes,
  stripExtension,
} from './lib/fileVault';
import {
  deleteDriveFile,
  DriveAuthError,
  listAppDriveFiles,
  makeDriveStorageKey,
  makeDriveViewUrl,
  parseDriveFileId,
  replaceFileInDrive,
  uploadFileToDrive,
  type DriveFileEntry,
} from './lib/googleDrive';
import { doc, getDoc } from 'firebase/firestore';
import {
  auth,
  connectGoogleDrive,
  db,
  getDriveAccessToken,
  signInWithGoogle,
  signOutUser,
  subscribeDriveToken,
} from './lib/firebase';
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

const VALID_TABS = new Set<NavTab>(NAV_ITEMS.map((item) => item.id));
const TAB_STORAGE_KEY = 'arcadevault_active_tab';
const ENTERED_STORAGE_KEY = 'arcadevault_entered';
const FOLDER_STORAGE_KEY = 'arcadevault_active_folder';

function resolveInitialTab(): NavTab {
  try {
    const hashTab = window.location.hash.replace(/^#/, '').trim() as NavTab;
    if (VALID_TABS.has(hashTab)) return hashTab;
    const saved = window.localStorage.getItem(TAB_STORAGE_KEY) as NavTab | null;
    if (saved && VALID_TABS.has(saved)) return saved;
  } catch {
    // ignore storage access issues
  }
  return 'home';
}

function hasEnteredBefore(): boolean {
  try {
    if (window.sessionStorage.getItem(ENTERED_STORAGE_KEY) === '1') return true;
    if (window.localStorage.getItem(ENTERED_STORAGE_KEY) === '1') return true;
    const hashTab = window.location.hash.replace(/^#/, '').trim() as NavTab;
    if (hashTab && VALID_TABS.has(hashTab) && hashTab !== 'home') return true;
  } catch {
    // ignore
  }
  return false;
}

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

  const [activeTab, setActiveTab] = useState<NavTab>(() => resolveInitialTab());
  const [introPhase, setIntroPhase] = useState<'idle' | 'entering' | 'done'>(() =>
    hasEnteredBefore() ? 'done' : 'idle'
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [focusLabId, setFocusLabId] = useState<string | null>(null);
  const [focusFolderTarget, setFocusFolderTarget] = useState<{ folderId: string; nonce: number } | null>(null);
  const [mcqJumpTarget, setMcqJumpTarget] = useState<{ deckId: string; questionIdx?: number; nonce: number } | null>(null);
  const [quizOpen, setQuizOpen] = useState(false);
  const [readerState, setReaderState] = useState<{ item: ReaderItem; autoListen: boolean } | null>(null);
  const [recentVisits, setRecentVisits] = useState<RecentVisitItem[]>([]);
  const [sfxMuted, setSfxMuted] = useState<boolean>(() => sfx.isMuted());
  const [driveConnected, setDriveConnected] = useState<boolean>(() => Boolean(getDriveAccessToken()));
  const [driveGateError, setDriveGateError] = useState<string | null>(null);
  const [connectingDriveGate, setConnectingDriveGate] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [duplicatePrompt, setDuplicatePrompt] = useState<{
    incomingName: string;
    incomingSize: number;
    existingLocation: string;
    existingSize: number | null;
    suggestedName: string;
    takenLowerNames: Set<string>;
    resolve: (choice: { action: 'replace' } | { action: 'rename'; newName: string } | { action: 'skip' }) => void;
  } | null>(null);
  const [duplicateRenameInput, setDuplicateRenameInput] = useState('');
  const [duplicateRenameError, setDuplicateRenameError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<XpToast[]>([]);

  useEffect(() => subscribeDriveToken(setDriveConnected), []);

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
  const [readOnlyDriveFileId] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('drive');
  });
  const isReadOnly = Boolean(readOnlyViewUid || readOnlyDriveFileId);
  const [readOnlyError, setReadOnlyError] = useState<string | null>(null);

  const exitReadOnlyToOwnVault = () => {
    window.location.search = '';
  };

  const recentStorageKey = useMemo(() => {
    if (isReadOnly) return `arcadevault_recent_view_${readOnlyDriveFileId || readOnlyViewUid}`;
    if (user?.uid) return `arcadevault_recent_${user.uid}`;
    return null;
  }, [isReadOnly, readOnlyDriveFileId, readOnlyViewUid, user?.uid]);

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

  const loadReadOnlyVault = useCallback(async () => {
    if (!isReadOnly) return;
    setLoadingData(true);
    setReadOnlyError(null);
    try {
      if (readOnlyDriveFileId) {
        const state = await loadPublicDriveVault(readOnlyDriveFileId);
        setProfile(state.profile);
        setTimetable(state.timetable);
        setLabs(state.labs);
        setNotes(state.notes);
        setMcqDecks(state.mcqDecks);
        setInterviews(state.interviews);
        setFiles(state.files);
        setFileFolders(state.fileFolders);
        setFunItems(state.funItems);
        setIntroPhase('done');
        return;
      }
      if (readOnlyViewUid) {
        const [prof, inv] = await Promise.all([
          getDoc(doc(db, 'users', readOnlyViewUid)).then((snap) => (snap.exists() ? (snap.data() as UserProfile) : null)).catch(() => null),
          loadLegacyAllInventory(readOnlyViewUid),
        ]);
        const today = new Date().toISOString().slice(0, 10);
        setProfile({
          ownerId: readOnlyViewUid,
          displayName: prof?.displayName || 'Shared Vault',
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
        });
        setTimetable(inv.timetable);
        setLabs(inv.labs);
        setNotes(inv.notes.map((n) => ({ ...n, mastery: 0, lastReviewedAt: '' })));
        setMcqDecks(inv.mcqDecks.map((d) => ({ ...d, lastPracticeScore: -1, lastPracticeTotal: 0 })));
        setInterviews(inv.interviews);
        setFiles(inv.files);
        setFileFolders(inv.fileFolders);
        setFunItems(inv.funItems);
        setIntroPhase('done');
      }
    } catch (err) {
      setReadOnlyError(err instanceof Error ? err.message : 'Could not load shared vault.');
      setIntroPhase('done');
    } finally {
      setLoadingData(false);
    }
  }, [isReadOnly, readOnlyDriveFileId, readOnlyViewUid]);

  useEffect(() => {
    if (!isReadOnly) return;
    void loadReadOnlyVault();
  }, [isReadOnly, loadReadOnlyVault]);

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

  // Fetch user profile & inventory from Google Drive once authenticated + Drive connected
  const refreshUserData = useCallback(async (u: User) => {
    if (isReadOnly || !getDriveAccessToken()) return;
    setLoadingData(true);
    setDriveGateError(null);
    try {
      const { state, migrated } = await loadDriveVault(
        u.uid,
        u.displayName || u.email?.split('@')[0] || 'Player One'
      );
      setProfile(state.profile);
      setTimetable(state.timetable);
      setLabs(state.labs);
      setNotes(state.notes);
      setMcqDecks(state.mcqDecks);
      setInterviews(state.interviews);
      setFiles(state.files);
      setFileFolders(state.fileFolders);
      setFunItems(state.funItems);
      if (migrated) {
        pushToast('Migrated your existing vault data into Google Drive!', undefined, 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not load vault data from Google Drive.';
      setDriveGateError(msg);
      pushToast(msg, undefined, 'warn');
    } finally {
      setLoadingData(false);
    }
  }, [isReadOnly, pushToast]);

  // Keep activeTab synced to URL hash + localStorage so reloads land on the same page
  useEffect(() => {
    if (isReadOnly) return;
    try {
      window.localStorage.setItem(TAB_STORAGE_KEY, activeTab);
      const targetHash = activeTab === 'home' ? '' : `#${activeTab}`;
      if (window.location.hash !== targetHash) {
        const nextUrl = `${window.location.pathname}${window.location.search}${targetHash}`;
        window.history.replaceState(null, '', nextUrl);
      }
    } catch {
      // ignore
    }
  }, [activeTab, isReadOnly]);

  useEffect(() => {
    const onHashChange = () => {
      const hashTab = window.location.hash.replace(/^#/, '').trim() as NavTab;
      if (VALID_TABS.has(hashTab)) {
        setActiveTab(hashTab);
      } else if (!window.location.hash) {
        setActiveTab('home');
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    if (isReadOnly || !authReady) return;
    if (!user) {
      resetDriveVaultCache();
      setProfile(null);
      setTimetable([]);
      setLabs([]);
      setNotes([]);
      setMcqDecks([]);
      setInterviews([]);
      setFiles([]);
      setFileFolders([]);
      setFunItems([]);
      setDriveGateError(null);
      setIntroPhase(hasEnteredBefore() ? 'done' : 'idle');
      return;
    }
    if (!driveConnected) return;
    void refreshUserData(user);
  }, [isReadOnly, authReady, user, driveConnected, refreshUserData]);

  // Award XP, check Daily Quests & theme unlocks
  const awardXp = useCallback(
    async (baseXp: number, reason: string, questId?: string) => {
      if (isReadOnly || !user || !profile) return;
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

      await driveUpdateProfileProgress(user.uid, {
        xp: nextXp,
        level: nextLevel,
        dailyXpEarned: nextDaily,
        completedQuestIds: nextCompleted,
      });
    },
    [isReadOnly, user, profile, pushToast]
  );

  const handleSwitchTheme = useCallback(
    async (themeId: ThemeId) => {
      if (isReadOnly || !user || !profile) return;
      const themeDef = THEMES.find((t) => t.id === themeId);
      if (!themeDef || profile.xp < themeDef.minXp) return;
      setProfile((prev) => (prev ? { ...prev, activeTheme: themeId } : prev));
      document.documentElement.setAttribute('data-theme', themeId);
      sfx.flip();
      pushToast(`Switched to ${themeDef.name}`);
      await driveUpdateProfileProgress(user.uid, { activeTheme: themeId });
    },
    [isReadOnly, user, profile, pushToast]
  );

  const cycleUnlockedTheme = () => {
    if (isReadOnly || !profile) return;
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
    if ((!user && !isReadOnly) || introPhase !== 'done') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, isReadOnly, introPhase]);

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
        setFocusFolderTarget({ folderId: sel.item.folderId || '', nonce: Date.now() });
        recordRecentVisit({
          kind: 'file',
          itemId: sel.item.id,
          title: sel.item.title,
          subtitle: sel.item.subject || sel.item.kind,
          tab: 'files',
        });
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
  }, [openReaderWithHistory, recordRecentVisit]);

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
        setFocusFolderTarget({ folderId: match.folderId || '', nonce: Date.now() });
        recordRecentVisit({
          kind: 'file',
          itemId: match.id,
          title: match.title,
          subtitle: match.subject || match.kind,
          tab: 'files',
        });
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

  const handleSignOut = async () => {
    try {
      window.sessionStorage.removeItem(ENTERED_STORAGE_KEY);
      window.localStorage.removeItem(ENTERED_STORAGE_KEY);
      window.localStorage.removeItem(TAB_STORAGE_KEY);
      window.localStorage.removeItem(FOLDER_STORAGE_KEY);
    } catch {
      // ignore
    }
    setActiveTab('home');
    setIntroPhase('idle');
    await signOutUser();
  };

  const handleLoadStarterPack = async (batch: LabBatch) => {
    if (isReadOnly || !user || !profile) return;
    setLoadingStarter(true);
    try {
      await driveSeedStarterPack(user.uid, profile, batch);
      await refreshUserData(user);
      sfx.levelUp();
      pushToast(`Loaded Sem 6 pack (Batch ${batch})!`, 40, 'success');
    } finally {
      setLoadingStarter(false);
    }
  };

  const handleImportSem6Timetable = async (batch: LabBatch) => {
    if (isReadOnly || !user) return;
    await driveImportSem6Timetable(user.uid, batch);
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
    if (isReadOnly || !user) return;
    const saved = await driveSaveTimetableEntry(user.uid, input);
    setTimetable((prev) =>
      input.id ? prev.map((t) => (t.id === saved.id ? saved : t)) : [saved, ...prev]
    );
    await awardXp(input.id ? 5 : 10, input.id ? 'Class updated' : 'Class added');
  };

  const handleDeleteTimetable = async (id: string) => {
    if (isReadOnly || !user) return;
    const target = timetable.find((t) => t.id === id);
    setPendingConfirm({
      title: 'Delete Class Slot?',
      message: `Remove "${target?.subject || 'this class slot'}" from your Google Drive vault?`,
      confirmLabel: 'Delete Slot',
      onConfirm: async () => {
        await driveDeleteTimetableEntry(user.uid, id);
        setTimetable((prev) => prev.filter((t) => t.id !== id));
        pushToast('Removed class slot');
      },
    });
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
    if (isReadOnly || !user) throw new Error('Read-only mode');
    const saved = await driveSaveLabProgram(user.uid, input);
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
    if (isReadOnly || !user) return;
    const target = labs.find((l) => l.id === id);
    setPendingConfirm({
      title: 'Delete Lab Program?',
      message: `Permanently remove "${target?.title || 'this lab program'}" from your Google Drive vault?`,
      confirmLabel: 'Delete Lab',
      onConfirm: async () => {
        await driveDeleteLabProgram(user.uid, id);
        setLabs((prev) => prev.filter((l) => l.id !== id));
        removeRecentVisit('lab', id);
        pushToast('Removed lab program');
      },
    });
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
    if (isReadOnly || !user) throw new Error('Read-only mode');
    const saved = await driveSaveNoteItem(user.uid, input);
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
    if (isReadOnly || !user) return;
    const target = notes.find((n) => n.id === id);
    setPendingConfirm({
      title: 'Delete Note?',
      message: `Permanently remove "${target?.title || 'this note'}" from your Google Drive vault?`,
      confirmLabel: 'Delete Note',
      onConfirm: async () => {
        await driveDeleteNoteItem(user.uid, id);
        setNotes((prev) => prev.filter((n) => n.id !== id));
        removeRecentVisit('note', id);
        pushToast('Removed note');
      },
    });
  };

  const handleCardMastered = async (card: NoteItem) => {
    if (isReadOnly || !user) return;
    const nextMastery = Math.min(3, card.mastery + 1);
    setNotes((prev) =>
      prev.map((n) =>
        n.id === card.id
          ? { ...n, mastery: nextMastery, lastReviewedAt: new Date().toISOString().slice(0, 10) }
          : n
      )
    );
    await driveUpdateNoteMastery(user.uid, card.id, nextMastery);
    await awardXp(10, 'Flashcard cleared');
  };

  const handleLoadMcqQuestions = async (deckId: string): Promise<McqQuestion[]> => {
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
    if (isReadOnly) {
      if (deck?.driveFileId) {
        return loadPublicDriveMcqQuestions(deck.driveFileId);
      }
      if (readOnlyViewUid) {
        return loadLegacyMcqQuestions(readOnlyViewUid, deckId);
      }
      return [];
    }
    if (!user?.uid) return [];
    return driveLoadMcqDeckQuestions(user.uid, deckId);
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
    if (isReadOnly || !user) throw new Error('Read-only mode');
    const saved = await driveSaveMcqDeck(user.uid, input);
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
    if (isReadOnly || !user) return;
    setMcqDecks((prev) =>
      prev.map((d) =>
        d.id === deckId ? { ...d, lastPracticeScore: score, lastPracticeTotal: total } : d
      )
    );
    await driveUpdateMcqDeckMeta(user.uid, deckId, {
      lastPracticeScore: score,
      lastPracticeTotal: total,
    });
    await awardXp(10, `MCQ round: ${score}/${total}`);
  };

  const handleDeleteMcqDeck = async (deckId: string) => {
    if (isReadOnly || !user) return;
    const target = mcqDecks.find((d) => d.id === deckId);
    setPendingConfirm({
      title: 'Delete MCQ Deck?',
      message: `Permanently delete "${target?.title || 'this MCQ deck'}" from your Google Drive vault?`,
      confirmLabel: 'Delete Deck',
      onConfirm: async () => {
        await driveDeleteMcqDeck(user.uid, deckId);
        setMcqDecks((prev) => prev.filter((d) => d.id !== deckId));
        removeRecentVisit('mcq', deckId);
        pushToast('Deleted MCQ deck');
      },
    });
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
    if (isReadOnly || !user) throw new Error('Read-only mode');
    const saved = await driveSaveInterviewItem(user.uid, input);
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
    if (isReadOnly || !user) return;
    const target = interviews.find((i) => i.id === id);
    setPendingConfirm({
      title: 'Delete Interview Topic?',
      message: `Permanently remove "${target?.title || 'this topic'}" from your Google Drive vault?`,
      confirmLabel: 'Delete Topic',
      onConfirm: async () => {
        await driveDeleteInterviewItem(user.uid, id);
        setInterviews((prev) => prev.filter((i) => i.id !== id));
        removeRecentVisit('interview', id);
        pushToast('Removed interview topic');
      },
    });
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
    if (isReadOnly || !user) throw new Error('Read-only mode');
    const saved = await driveSaveFileRecord(user.uid, input);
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

  const handleConnectDrive = async (): Promise<string> => {
    try {
      const token = await connectGoogleDrive();
      setDriveConnected(true);
      setDriveGateError(null);
      pushToast('Google Drive connected!', undefined, 'success');
      return token;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Drive connection was cancelled.';
      setDriveGateError(msg);
      pushToast(msg, undefined, 'warn');
      throw new Error(msg);
    }
  };

  const suggestUniqueFileName = (originalName: string, takenLowerNames: Set<string>): string => {
    const trimmed = originalName.trim() || 'file';
    const dotIdx = trimmed.lastIndexOf('.');
    const hasExt = dotIdx > 0 && dotIdx < trimmed.length - 1;
    const stem = hasExt ? trimmed.slice(0, dotIdx) : trimmed;
    const ext = hasExt ? trimmed.slice(dotIdx) : '';
    let counter = 2;
    while (counter < 1000) {
      const candidate = `${stem} (${counter})${ext}`;
      if (!takenLowerNames.has(candidate.toLowerCase())) {
        return candidate;
      }
      counter++;
    }
    return `${stem}_${Date.now()}${ext}`;
  };

  const askDuplicateFileResolution = (params: {
    incomingName: string;
    incomingSize: number;
    existingLocation: string;
    existingSize: number | null;
    takenLowerNames: Set<string>;
  }): Promise<{ action: 'replace' } | { action: 'rename'; newName: string } | { action: 'skip' }> => {
    const suggested = suggestUniqueFileName(params.incomingName, params.takenLowerNames);
    setDuplicateRenameInput(suggested);
    setDuplicateRenameError(null);
    return new Promise((resolve) => {
      setDuplicatePrompt({
        ...params,
        suggestedName: suggested,
        resolve,
      });
    });
  };

  const handleUploadFiles = async (
    fileList: File[],
    defaultSubject: string,
    defaultTags: string[],
    targetFolderId = '',
    onProgress?: (info: { fileName: string; completedFiles: number; totalFiles: number; percent: number }) => void
  ) => {
    if (isReadOnly || !user || fileList.length === 0) return;
    let importedCode = 0;
    let importedNotes = 0;
    let storedDrive = 0;
    let replacedDrive = 0;

    let driveToken = getDriveAccessToken();
    if (!driveToken) {
      try {
        driveToken = await connectGoogleDrive();
        setDriveConnected(true);
      } catch (err) {
        pushToast(
          err instanceof Error
            ? `${err.message} Tap "Connect Google Drive" first.`
            : 'Tap "Connect Google Drive" first to upload files.',
          undefined,
          'warn'
        );
        return;
      }
    }

    type QueuedTask =
      | { kind: 'code'; file: File; language: LabLanguage }
      | { kind: 'text'; file: File }
      | {
          kind: 'drive-create';
          file: File;
          classifiedKind: FileKind;
        }
      | {
          kind: 'drive-replace';
          file: File;
          classifiedKind: FileKind;
          existingDriveId: string | null;
          existingRecord: FileRecord | null;
        };

    const driveBoundCount = fileList.filter((f) => {
      const c = classifyUploadedFile(f);
      return c.route !== 'code';
    }).length;

    const existingDriveByLower = new Map<string, DriveFileEntry[]>();
    if (driveBoundCount > 0 && driveToken) {
      try {
        const driveEntries = await listAppDriveFiles(driveToken);
        for (const entry of driveEntries) {
          const key = entry.name.trim().toLowerCase();
          if (!key) continue;
          const list = existingDriveByLower.get(key) ?? [];
          list.push(entry);
          existingDriveByLower.set(key, list);
        }
      } catch (err) {
        if (err instanceof DriveAuthError) {
          pushToast(err.message, undefined, 'warn');
          return;
        }
      }
    }

    const folderMap = new Map<string, FileFolder>();
    fileFolders.forEach((fld) => folderMap.set(fld.id, fld));
    const describeFolderPath = (fid?: string): string => {
      if (!fid || !folderMap.has(fid)) return 'Vault Root';
      const parts: string[] = [];
      const seen = new Set<string>();
      let cur = fid;
      while (cur && !seen.has(cur)) {
        seen.add(cur);
        const fld = folderMap.get(cur);
        if (!fld) break;
        parts.unshift(fld.name);
        cur = fld.parentId;
      }
      return parts.length > 0 ? parts.join(' / ') : 'Vault Root';
    };

    const existingRecordsByLower = new Map<string, FileRecord[]>();
    for (const rec of files) {
      if (!rec.fileName || (rec.fileName === 'external-link' && !rec.storageKey)) continue;
      const key = rec.fileName.trim().toLowerCase();
      if (!key) continue;
      const list = existingRecordsByLower.get(key) ?? [];
      list.push(rec);
      existingRecordsByLower.set(key, list);
    }

    const takenLowerNames = new Set<string>([
      ...existingDriveByLower.keys(),
      ...existingRecordsByLower.keys(),
    ]);

    const tasks: QueuedTask[] = [];

    for (const rawFile of fileList) {
      const classified = classifyUploadedFile(rawFile);
      if (classified.route === 'code' && 'language' in classified) {
        tasks.push({ kind: 'code', file: rawFile, language: classified.language });
        continue;
      }

      const lower = rawFile.name.trim().toLowerCase();
      const matchingDriveEntries = existingDriveByLower.get(lower) ?? [];
      const matchingRecords = existingRecordsByLower.get(lower) ?? [];
      const batchSameNameIdx = tasks.findIndex(
        (t) =>
          (t.kind === 'drive-create' || t.kind === 'drive-replace') &&
          t.file.name.trim().toLowerCase() === lower
      );

      if (matchingDriveEntries.length > 0 || matchingRecords.length > 0 || batchSameNameIdx !== -1) {
        const preferredRecord =
          matchingRecords.find((r) => (r.folderId || '') === targetFolderId) ??
          matchingRecords[0] ??
          null;
        const preferredDriveEntry =
          matchingDriveEntries.find((d) => d.id === parseDriveFileId(preferredRecord?.storageKey)) ??
          matchingDriveEntries[0] ??
          null;

        const existingLocation = preferredRecord
          ? `Google Drive (${describeFolderPath(preferredRecord.folderId)})`
          : batchSameNameIdx !== -1
            ? 'this upload batch'
            : 'Google Drive (ArcadeVault folder)';
        const existingSize =
          preferredDriveEntry?.size || preferredRecord?.sizeBytes || null;

        const choice = await askDuplicateFileResolution({
          incomingName: rawFile.name,
          incomingSize: rawFile.size,
          existingLocation,
          existingSize,
          takenLowerNames,
        });

        if (choice.action === 'skip') {
          continue;
        }

        if (choice.action === 'rename') {
          const renamedFile = new File([rawFile], choice.newName, {
            type: rawFile.type,
            lastModified: rawFile.lastModified,
          });
          const renamedLower = choice.newName.trim().toLowerCase();
          takenLowerNames.add(renamedLower);
          const renamedClassified = classifyUploadedFile(renamedFile);
          tasks.push({
            kind: 'drive-create',
            file: renamedFile,
            classifiedKind: renamedClassified.kind,
          });
          continue;
        }

        // choice.action === 'replace'
        const existingDriveId =
          parseDriveFileId(preferredRecord?.storageKey) ??
          preferredDriveEntry?.id ??
          null;

        if (batchSameNameIdx !== -1) {
          tasks[batchSameNameIdx] =
            existingDriveId || preferredRecord
              ? {
                  kind: 'drive-replace',
                  file: rawFile,
                  classifiedKind: classified.kind,
                  existingDriveId,
                  existingRecord: preferredRecord,
                }
              : {
                  kind: 'drive-create',
                  file: rawFile,
                  classifiedKind: classified.kind,
                };
          continue;
        }

        tasks.push({
          kind: 'drive-replace',
          file: rawFile,
          classifiedKind: classified.kind,
          existingDriveId,
          existingRecord: preferredRecord,
        });
      } else {
        takenLowerNames.add(lower);
        tasks.push({
          kind: 'drive-create',
          file: rawFile,
          classifiedKind: classified.kind,
        });
      }
    }

    if (tasks.length === 0) {
      return;
    }

    const fileFractions = new Array<number>(tasks.length).fill(0);
    const reportProgress = (activeName: string) => {
      if (!onProgress) return;
      const ratio = fileFractions.reduce((sum, v) => sum + v, 0) / tasks.length;
      const completedFiles = fileFractions.filter((v) => v >= 1).length;
      onProgress({
        fileName: activeName,
        completedFiles,
        totalFiles: tasks.length,
        percent: Math.min(100, Math.round(ratio * 100)),
      });
    };

    const processTask = async (task: QueuedTask, index: number) => {
      const file = task.file;
      const baseTitle = stripExtension(file.name) || file.name;
      reportProgress(file.name);

      if (task.kind === 'code') {
        const text = await file.text();
        const formatted = formatCodeSnippet(text.slice(0, MAX_LEN.code), task.language, 2);
        const saved = await driveSaveLabProgram(user.uid, {
          title: baseTitle,
          subject: defaultSubject || 'Uploaded Lab',
          experimentNo: '',
          language: task.language,
          code: formatted,
          notes: `Uploaded from ${file.name}`,
          tags: defaultTags.length > 0 ? defaultTags : [task.language.toLowerCase()],
          status: 'Draft',
        });
        setLabs((prev) => [saved, ...prev]);
        importedCode++;
        fileFractions[index] = 1;
        reportProgress(file.name);
        return;
      }

      if (task.kind === 'text') {
        const text = await file.text();
        const saved = await driveSaveNoteItem(user.uid, {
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
        fileFractions[index] = 1;
        reportProgress(file.name);
        return;
      }

      if (!driveToken) {
        fileFractions[index] = 1;
        reportProgress(file.name);
        return;
      }

      if (task.kind === 'drive-replace') {
        try {
          const uploaded = await replaceFileInDrive(
            driveToken,
            task.existingDriveId,
            file,
            (pct) => {
              fileFractions[index] = Math.min(0.9, (pct / 100) * 0.9);
              reportProgress(`${file.name} (Replacing in Google Drive)`);
            }
          );
          fileFractions[index] = 0.95;
          reportProgress(`${file.name} (Updating index)`);

          const existingRec = task.existingRecord;
          if (existingRec?.storageKey && !parseDriveFileId(existingRec.storageKey)) {
            await deleteFileBlob(existingRec.storageKey).catch(() => undefined);
          }

          const saved = await driveSaveFileRecord(user.uid, {
            id: existingRec?.id,
            mode: existingRec ? 'update' : 'create',
            title: existingRec?.title || baseTitle,
            fileName: file.name,
            mimeType:
              file.type ||
              uploaded.mimeType ||
              existingRec?.mimeType ||
              (task.classifiedKind === 'PDF' ? 'application/pdf' : 'application/octet-stream'),
            kind: task.classifiedKind,
            sizeBytes: file.size,
            subject: existingRec?.subject || defaultSubject,
            notes: existingRec?.notes || '',
            tags: existingRec?.tags.length ? existingRec.tags : defaultTags,
            externalUrl: uploaded.webViewLink || makeDriveViewUrl(uploaded.id),
            storageKey: makeDriveStorageKey(uploaded.id),
            folderId: existingRec ? (targetFolderId || existingRec.folderId || '') : targetFolderId,
            chunkCount: 0,
          });
          setFiles((prev) =>
            existingRec
              ? prev.map((f) => (f.id === saved.id ? saved : f))
              : [saved, ...prev.filter((f) => f.id !== saved.id)]
          );
          replacedDrive++;
          fileFractions[index] = 1;
          reportProgress(file.name);
        } catch (err) {
          let msg = err instanceof Error ? err.message : `Failed to replace ${file.name} in Google Drive`;
          try {
            const parsed = JSON.parse(msg) as { error?: string };
            if (parsed.error) msg = parsed.error;
          } catch {
            // plain error text
          }
          pushToast(msg, undefined, 'warn');
          fileFractions[index] = 1;
          reportProgress(file.name);
        }
        return;
      }

      try {
        const uploaded = await uploadFileToDrive(driveToken, file, (pct) => {
          fileFractions[index] = Math.min(0.9, (pct / 100) * 0.9);
          reportProgress(`${file.name} (Google Drive)`);
        });
        fileFractions[index] = 0.95;
        reportProgress(`${file.name} (Saving index)`);

        let saved: FileRecord;
        try {
          saved = await driveSaveFileRecord(user.uid, {
            mode: 'create',
            title: baseTitle,
            fileName: file.name,
            mimeType:
              file.type ||
              uploaded.mimeType ||
              (task.classifiedKind === 'PDF' ? 'application/pdf' : 'application/octet-stream'),
            kind: task.classifiedKind,
            sizeBytes: file.size,
            subject: defaultSubject,
            notes: '',
            tags: defaultTags,
            externalUrl: uploaded.webViewLink || makeDriveViewUrl(uploaded.id),
            storageKey: makeDriveStorageKey(uploaded.id),
            folderId: targetFolderId,
            chunkCount: 0,
          });
        } catch (saveErr) {
          await deleteDriveFile(driveToken, uploaded.id).catch(() => undefined);
          throw saveErr;
        }
        setFiles((prev) => [saved, ...prev.filter((f) => f.id !== saved.id)]);
        storedDrive++;
        fileFractions[index] = 1;
        reportProgress(file.name);
      } catch (err) {
        let msg = err instanceof Error ? err.message : `Failed to upload ${file.name} to Google Drive`;
        try {
          const parsed = JSON.parse(msg) as { error?: string };
          if (parsed.error) msg = parsed.error;
        } catch {
          // plain error text
        }
        pushToast(msg, undefined, 'warn');
        fileFractions[index] = 1;
        reportProgress(file.name);
      }
    };

    const FILE_CONCURRENCY = 3;
    let cursor = 0;
    await Promise.all(
      Array.from({ length: Math.min(FILE_CONCURRENCY, tasks.length) }, async () => {
        while (true) {
          const idx = cursor++;
          if (idx >= tasks.length) break;
          await processTask(tasks[idx], idx);
        }
      })
    );

    const parts: string[] = [];
    if (storedDrive > 0) parts.push(`${storedDrive} file${storedDrive > 1 ? 's' : ''} to Google Drive`);
    if (replacedDrive > 0) parts.push(`replaced ${replacedDrive} existing file${replacedDrive > 1 ? 's' : ''}`);
    if (importedCode > 0) parts.push(`${importedCode} lab${importedCode > 1 ? 's' : ''} routed to Lab Vault`);
    if (importedNotes > 0) parts.push(`${importedNotes} note${importedNotes > 1 ? 's' : ''} routed to Notes`);
    if (parts.length > 0) {
      void awardXp(15, `Uploaded ${parts.join(', ')}`, 'q_upload');
    }
  };

  const handleRefreshFiles = async () => {
    if (isReadOnly) {
      await loadReadOnlyVault();
      pushToast('Synced shared file index');
      return;
    }
    if (!user) return;
    const { files: freshFiles, fileFolders: freshFolders } = await refreshDriveFilesAndFolders(user.uid);
    setFiles(freshFiles);
    setFileFolders(freshFolders);
    pushToast('Synced file index from Google Drive');
  };

  const handleDeleteFile = async (record: FileRecord) => {
    if (isReadOnly || !user) return;
    const driveFileId = parseDriveFileId(record.storageKey);
    try {
      if (driveFileId) {
        const token = getDriveAccessToken() ?? (await handleConnectDrive());
        await deleteDriveFile(token, driveFileId);
      } else if (record.storageKey) {
        await deleteFileBlob(record.storageKey).catch(() => undefined);
      }
      await driveDeleteFileRecord(user.uid, record.id);
      setFiles((prev) => prev.filter((f) => f.id !== record.id));
      removeRecentVisit('file', record.id);
      pushToast(driveFileId ? 'Permanently deleted from Google Drive & vault' : 'Deleted file');
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Failed to delete ${record.title}`;
      pushToast(msg, undefined, 'warn');
      throw new Error(msg);
    }
  };

  const handleSaveFolder = async (input: { id?: string; name: string; parentId?: string }): Promise<FileFolder> => {
    if (isReadOnly || !user) throw new Error('Read-only mode');
    const saved = await driveSaveFileFolder(user.uid, input);
    setFileFolders((prev) => {
      const next = input.id ? prev.map((fld) => (fld.id === saved.id ? saved : fld)) : [...prev, saved];
      return next.sort((a, b) => a.name.localeCompare(b.name));
    });
    pushToast(input.id ? `Renamed folder to "${saved.name}"` : `Created folder "${saved.name}"`);
    return saved;
  };

  const handleDeleteFolder = async (folder: FileFolder, mode: 'move' | 'cascade' = 'move') => {
    if (isReadOnly || !user) return;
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
      const driveFileIds = filesToDelete
        .map((f) => parseDriveFileId(f.storageKey))
        .filter((id): id is string => Boolean(id));

      try {
        if (driveFileIds.length > 0) {
          const token = getDriveAccessToken() ?? (await handleConnectDrive());
          await Promise.all(driveFileIds.map((did) => deleteDriveFile(token, did)));
        }

        await Promise.all(
          filesToDelete
            .filter((f) => f.storageKey && !parseDriveFileId(f.storageKey))
            .map((f) => deleteFileBlob(f.storageKey).catch(() => undefined))
        );
        await driveDeleteFileFolderCascade(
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
      } catch (err) {
        const msg = err instanceof Error ? err.message : `Failed to delete "${folder.name}"`;
        pushToast(msg, undefined, 'warn');
        throw new Error(msg);
      }
      return;
    }

    const fallbackParentId = folder.parentId || '';
    await driveDeleteFileFolder(user.uid, folder.id, fallbackParentId);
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
    if (isReadOnly || !user) return;
    await driveMoveFileToFolder(user.uid, file.id, targetFolderId);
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
    if (isReadOnly || !user) throw new Error('Read-only mode');
    const saved = await driveSaveFunItem(user.uid, input);
    setFunItems((prev) =>
      input.id ? prev.map((f) => (f.id === saved.id ? saved : f)) : [saved, ...prev]
    );
    pushToast(input.id ? 'Updated stash item' : 'Added to Fun Corner');
    return saved;
  };

  const handleDeleteFunItem = async (item: FunItem) => {
    if (isReadOnly || !user) return;
    setPendingConfirm({
      title: 'Delete Stash Item?',
      message: `Remove "${item.title}" from your Google Drive vault?`,
      confirmLabel: 'Remove Item',
      onConfirm: async () => {
        if (item.storageKey) {
          await deleteFileBlob(item.storageKey).catch(() => undefined);
        }
        await driveDeleteFunItem(user.uid, item.id);
        setFunItems((prev) => prev.filter((f) => f.id !== item.id));
        pushToast('Removed item');
      },
    });
  };

  const handleSnakeScore = async (score: number) => {
    if (isReadOnly || !user || !profile) return;
    const isNewBest = score > profile.bestSnakeScore;
    if (isNewBest) {
      setProfile((prev) => (prev ? { ...prev, bestSnakeScore: score } : prev));
      await driveUpdateProfileProgress(user.uid, { bestSnakeScore: score });
    }
    if (score >= 5) {
      await awardXp(isNewBest ? 10 : 0, isNewBest ? `New Snake best: ${score}` : 'Snake run cleared', 'q_snake');
    } else if (isNewBest && score > 0) {
      pushToast(`New Snake best: ${score}`, undefined, 'secondary');
    }
  };

  const handleMemoryComplete = async (moves: number) => {
    if (isReadOnly || !user || !profile) return;
    const isNewBest = profile.bestMemoryMoves === 0 || moves < profile.bestMemoryMoves;
    if (isNewBest) {
      setProfile((prev) => (prev ? { ...prev, bestMemoryMoves: moves } : prev));
      await driveUpdateProfileProgress(user.uid, { bestMemoryMoves: moves });
      await awardXp(15, `New Memory Flip best: ${moves} moves`);
    } else {
      await awardXp(5, `Memory Flip cleared in ${moves} moves`);
    }
  };

  /* ---------- Loading Gate ---------- */

  if (!authReady && !isReadOnly) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="comic-panel px-8 py-6 font-display text-2xl font-bold">
          Loading ArcadeVault...
        </div>
      </div>
    );
  }

  /* ---------- Sign-In Splash Screen ---------- */

  if (!user && !isReadOnly) {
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
                className="comic-btn comic-btn-primary w-full py-3.5 px-5 text-sm inline-flex items-center justify-center gap-2.5"
              >
                <span className="bg-white rounded-full p-1 inline-flex items-center justify-center shrink-0">
                  <svg className="w-4 h-4 block" viewBox="0 0 48 48" aria-hidden="true">
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                  </svg>
                </span>
                <span>{signingIn ? 'Opening Google Sign-In...' : 'Sign in with Google'}</span>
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

  const currentTabTitle = NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? 'Home';

  /* ---------- Google Drive Reconnect Gate (when returning to reloaded session) ---------- */

  if (user && !isReadOnly && !driveConnected) {
    return (
      <div className="min-h-screen flex items-center justify-center p-5 sm:p-8">
        <div className="comic-panel max-w-md w-full p-7 sm:p-8 space-y-5 text-center">
          <div className="space-y-2">
            <h1 className="font-display text-3xl font-bold">Connect Google Drive</h1>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              Signed in as <strong style={{ color: 'var(--text-main)' }}>{user.displayName || user.email}</strong>. Your entire ArcadeVault—notes, labs, timetable, MCQs, and uploaded files—is stored in your private Google Drive <strong style={{ color: 'var(--text-main)' }}>ArcadeVault</strong> folder.
            </p>
          </div>
          {driveGateError && (
            <p className="text-xs font-semibold" style={{ color: 'var(--accent-danger)' }}>
              {driveGateError}
            </p>
          )}
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={connectingDriveGate}
              onClick={async () => {
                setConnectingDriveGate(true);
                try {
                  await handleConnectDrive();
                  try {
                    window.sessionStorage.setItem(ENTERED_STORAGE_KEY, '1');
                    window.localStorage.setItem(ENTERED_STORAGE_KEY, '1');
                  } catch {
                    // ignore
                  }
                  setIntroPhase('done');
                } catch {
                  // error shown above
                } finally {
                  setConnectingDriveGate(false);
                }
              }}
              className="comic-btn comic-btn-primary w-full py-3 px-4 text-sm inline-flex items-center justify-center gap-2.5"
            >
              <span className="bg-white rounded-full p-1 inline-flex items-center justify-center shrink-0">
                <svg className="w-4 h-4 block" viewBox="0 0 48 48" aria-hidden="true">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
              </span>
              <span>
                {connectingDriveGate
                  ? 'Connecting Google Drive...'
                  : activeTab !== 'home'
                    ? `Connect Drive & Resume ${currentTabTitle}`
                    : 'Connect Google Drive'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="comic-btn comic-btn-secondary w-full py-2.5 text-xs"
            >
              Sign out / Switch account
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ---------- Read-Only Shared Vault Access Error ---------- */

  if (isReadOnly && readOnlyError && !loadingData) {
    return (
      <div className="min-h-screen flex items-center justify-center p-5 sm:p-8">
        <div className="comic-panel max-w-md w-full p-7 sm:p-8 space-y-5 text-center">
          <div className="space-y-2">
            <h1 className="font-display text-3xl font-bold">Shared Vault Unavailable</h1>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {readOnlyError}
            </p>
          </div>
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => void loadReadOnlyVault()}
              className="comic-btn comic-btn-secondary w-full py-2.5 text-xs"
            >
              Retry Loading Vault
            </button>
            <button
              type="button"
              onClick={exitReadOnlyToOwnVault}
              className="comic-btn comic-btn-primary w-full py-3 text-sm"
            >
              Create Your Own Vault
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ---------- Workspace ---------- */

  const rank = computeRank(profile?.xp ?? 0);

  return (
    <div className="min-h-screen flex flex-col">
      {isReadOnly && (
        <div
          className="px-4 sm:px-6 py-2 text-xs sm:text-sm font-semibold flex items-center justify-between gap-3 sticky top-0 z-50 border-b-2"
          style={{
            borderColor: 'var(--ink)',
            backgroundColor: 'var(--bg-surface)',
            color: 'var(--text-main)',
          }}
        >
          <span className="inline-flex items-center gap-2 min-w-0 truncate">
            <Eye className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-primary)' }} />
            <span className="truncate">
              Read-Only Shared Vault
              {profile?.displayName ? ` · ${profile.displayName}` : ''}
            </span>
          </span>
          <button
            type="button"
            onClick={exitReadOnlyToOwnVault}
            className="comic-btn comic-btn-primary px-3 py-1.5 text-xs shrink-0 whitespace-nowrap"
          >
            Create Your Own Vault
          </button>
        </div>
      )}
      <div className="flex-1 flex">

      {/* Start Screen & Enter Arcade Mode Launch Animation */}
      {introPhase !== 'done' && !isReadOnly && (
        <ArcadeStartScreen
          playerName={profile?.displayName ?? user?.displayName ?? 'Player One'}
          level={rank.level}
          xp={profile?.xp ?? 0}
          streak={profile?.streakCount ?? 0}
          onStartEntering={() => {
            try {
              window.sessionStorage.setItem(ENTERED_STORAGE_KEY, '1');
              window.localStorage.setItem(ENTERED_STORAGE_KEY, '1');
            } catch {
              // ignore
            }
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

            {/* Compact Footer */}
            {isReadOnly ? (
              <div className="space-y-2.5 pt-4 border-t-2" style={{ borderColor: 'var(--border-color)' }}>
                <p className="text-xs px-1 truncate" style={{ color: 'var(--text-muted)' }}>
                  Shared by {profile?.displayName || 'Vault Owner'}
                </p>
                <button
                  type="button"
                  onClick={exitReadOnlyToOwnVault}
                  className="comic-btn comic-btn-primary w-full py-2 text-xs"
                >
                  Create Your Own Vault
                </button>
              </div>
            ) : (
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
                    onClick={() => void handleSignOut()}
                    aria-label="Sign out"
                    title="Sign out"
                    className="comic-btn comic-btn-secondary w-9 h-8 p-0"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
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

        {/* Compact Footer */}
        {isReadOnly ? (
          <div className="space-y-2.5 pt-4 border-t-2" style={{ borderColor: 'var(--border-color)' }}>
            <p className="text-xs px-1 truncate" style={{ color: 'var(--text-muted)' }}>
              Shared by {profile?.displayName || 'Vault Owner'}
            </p>
            <button
              type="button"
              onClick={exitReadOnlyToOwnVault}
              className="comic-btn comic-btn-primary w-full py-2 text-xs"
            >
              Create Your Own Vault
            </button>
          </div>
        ) : (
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
                onClick={() => void handleSignOut()}
                aria-label="Sign out"
                title="Sign out"
                className="comic-btn comic-btn-secondary w-9 h-8 p-0"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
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
            {isReadOnly && (
              <span className="hidden sm:inline text-xs font-medium whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
                · View Only
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 sm:gap-4 shrink-0">
            {!isReadOnly && profile && (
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

            {user && !isReadOnly && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    const vaultId = getVaultDriveFileId() ?? (await ensureVaultDriveFileId(user.uid));
                    if (!vaultId) {
                      pushToast('Connect Google Drive first to generate a shareable vault link.', undefined, 'warn');
                      return;
                    }
                    const shareUrl = `${window.location.origin}${window.location.pathname}?view=${encodeURIComponent(user.uid)}&drive=${encodeURIComponent(vaultId)}`;
                    await navigator.clipboard.writeText(shareUrl);
                    pushToast('Read-only share link copied! (Make sure your Drive ArcadeVault folder is shared as Viewer)', undefined, 'success');
                  } catch (err) {
                    pushToast(
                      err instanceof Error ? err.message : 'Could not create share link right now.',
                      undefined,
                      'warn'
                    );
                  }
                }}
                className="comic-btn comic-btn-secondary px-3.5 py-2 text-xs sm:text-sm shrink-0"
                title="Copy shareable read-only link"
              >
                <Share2 className="w-4 h-4" />
                <span className="hidden sm:inline">Share</span>
              </button>
            )}

            {!isReadOnly && <PWAInstallButton />}

            {!isReadOnly && (
              <button
                type="button"
                onClick={() => setQuickAddOpen(true)}
                className="comic-btn comic-btn-primary px-4 py-2 text-xs sm:text-sm"
              >
                <Plus className="w-4 h-4" />
                Quick Add
              </button>
            )}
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
              readOnly={isReadOnly}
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
              readOnly={isReadOnly}
              onSave={handleSaveTimetable}
              onDelete={handleDeleteTimetable}
              onImportSem6={handleImportSem6Timetable}
            />
          ) : activeTab === 'labs' ? (
            <LabsView
              labs={labs}
              readOnly={isReadOnly}
              onSave={handleSaveLab}
              onDelete={handleDeleteLab}
              onToast={(msg) => pushToast(msg)}
              focusLabId={focusLabId}
            />
          ) : activeTab === 'notes' ? (
            <NotesView
              notes={notes}
              readOnly={isReadOnly}
              onSave={handleSaveNote}
              onDelete={handleDeleteNote}
              onOpenReader={openReaderWithHistory}
              onOpenQuiz={() => setQuizOpen(true)}
              onToast={(msg) => pushToast(msg)}
            />
          ) : activeTab === 'mcqs' ? (
            <McqStudioView
              decks={mcqDecks}
              readOnly={isReadOnly}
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
              readOnly={isReadOnly}
              onSave={handleSaveInterview}
              onDelete={handleDeleteInterview}
              onOpenReader={openReaderWithHistory}
            />
          ) : activeTab === 'files' ? (
            <FilesView
              files={files}
              folders={fileFolders}
              readOnly={isReadOnly}
              driveConnected={driveConnected}
              onConnectDrive={async () => {
                await handleConnectDrive();
              }}
              onUploadFiles={handleUploadFiles}
              onSaveMeta={handleSaveFileMeta}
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
              readOnly={isReadOnly}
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
      {!isReadOnly && (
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
      )}

      <BlockReaderModal
        item={readerState?.item ?? null}
        autoListen={readerState?.autoListen ?? false}
        readOnly={isReadOnly}
        onClose={() => setReaderState(null)}
        onMarkReviewed={(item) => {
          void awardXp(15, `Read "${item.title.slice(0, 28)}"`, 'q_read_one');
        }}
      />

      <FlashcardQuizModal
        open={quizOpen}
        cards={notes.filter((n) => n.isFlashcard)}
        readOnly={isReadOnly}
        onClose={() => setQuizOpen(false)}
        onCardMastered={(card) => void handleCardMastered(card)}
        onDeckComplete={() => void awardXp(10, 'Quiz deck completed!', 'q_flashcard')}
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

      {pendingConfirm && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(5, 7, 13, 0.72)' }}
          onClick={() => !confirmBusy && setPendingConfirm(null)}
        >
          <div
            className="comic-panel max-w-md w-full p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h3 className="font-display text-xl font-bold" style={{ color: 'var(--accent-danger)' }}>
                {pendingConfirm.title}
              </h3>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                {pendingConfirm.message}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setPendingConfirm(null)}
                className="comic-btn comic-btn-secondary px-4 py-2 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={async () => {
                  setConfirmBusy(true);
                  try {
                    await pendingConfirm.onConfirm();
                    setPendingConfirm(null);
                  } catch (err) {
                    pushToast(err instanceof Error ? err.message : 'Action failed', undefined, 'warn');
                  } finally {
                    setConfirmBusy(false);
                  }
                }}
                className="comic-btn comic-btn-danger px-4 py-2 text-xs"
              >
                {confirmBusy ? 'Updating Drive...' : pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {duplicatePrompt && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(5, 7, 13, 0.78)' }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const nextName = duplicateRenameInput.trim();
              if (!nextName) {
                setDuplicateRenameError('Enter a file name before uploading with a new name.');
                return;
              }
              if (nextName.length > MAX_LEN.fileName) {
                setDuplicateRenameError(`File name must be ${MAX_LEN.fileName} characters or fewer.`);
                return;
              }
              if (duplicatePrompt.takenLowerNames.has(nextName.toLowerCase())) {
                setDuplicateRenameError(`"${nextName}" also exists in Google Drive. Pick another name or click Replace.`);
                return;
              }
              const resolver = duplicatePrompt.resolve;
              setDuplicatePrompt(null);
              resolver({ action: 'rename', newName: nextName });
            }}
            className="comic-panel max-w-lg w-full p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--accent-warn)' }}>
                Same File Name Already Exists
              </div>
              <h3 className="font-display text-xl font-bold">
                "{duplicatePrompt.incomingName}" is already in Google Drive
              </h3>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                This file has the same name as another file in{' '}
                <strong style={{ color: 'var(--text-main)' }}>{duplicatePrompt.existingLocation}</strong>. Choose
                whether to replace the existing file (no duplicate created) or change the file name before uploading.
              </p>
              <p className="text-xs font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                New file: {formatBytes(duplicatePrompt.incomingSize)}
                {duplicatePrompt.existingSize !== null ? ` · Existing file: ${formatBytes(duplicatePrompt.existingSize)}` : ''}
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Change File Name (to keep both files)
              </label>
              <input
                type="text"
                value={duplicateRenameInput}
                onChange={(e) => {
                  setDuplicateRenameInput(e.target.value);
                  if (duplicateRenameError) setDuplicateRenameError(null);
                }}
                maxLength={MAX_LEN.fileName}
                placeholder={duplicatePrompt.suggestedName}
                className="comic-input w-full px-3 py-2 text-sm"
                autoFocus
              />
              {duplicateRenameError && (
                <p className="text-xs font-semibold" style={{ color: 'var(--accent-danger)' }}>
                  {duplicateRenameError}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  const resolver = duplicatePrompt.resolve;
                  setDuplicatePrompt(null);
                  resolver({ action: 'skip' });
                }}
                className="comic-btn comic-btn-secondary px-3.5 py-2 text-xs"
              >
                Cancel / Skip
              </button>
              <button
                type="submit"
                className="comic-btn comic-btn-secondary px-3.5 py-2 text-xs"
              >
                Rename &amp; Upload
              </button>
              <button
                type="button"
                onClick={() => {
                  const resolver = duplicatePrompt.resolve;
                  setDuplicatePrompt(null);
                  resolver({ action: 'replace' });
                }}
                className="comic-btn comic-btn-primary px-3.5 py-2 text-xs"
              >
                Replace Existing File
              </button>
            </div>
          </form>
        </div>
      )}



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
