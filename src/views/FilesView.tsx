import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileCode2,
  FileImage,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  FolderTree,
  Home,
  Layers,
  Link2,
  Pencil,
  RefreshCw,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { TagEditor } from '../components/TagEditor';
import { VoiceInput, VoiceTextarea } from '../components/VoiceField';
import { formatBytes } from '../lib/fileVault';
import {
  FILE_KINDS,
  isSafeHttpUrl,
  MAX_LEN,
  type FileFolder,
  type FileKind,
  type FileRecord,
} from '../types';

interface FilesViewProps {
  files: FileRecord[];
  folders: FileFolder[];
  readOnly?: boolean;
  driveConnected?: boolean;
  onConnectDrive?: () => Promise<void>;
  onUploadFiles: (
    fileList: File[],
    defaultSubject: string,
    defaultTags: string[],
    targetFolderId?: string,
    onProgress?: (info: { fileName: string; completedFiles: number; totalFiles: number; percent: number }) => void
  ) => Promise<void>;
  onSaveMeta: (meta: {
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
  }) => Promise<FileRecord>;
  onDelete: (record: FileRecord) => Promise<void>;
  onSaveFolder: (input: { id?: string; name: string; parentId?: string }) => Promise<FileFolder>;
  onDeleteFolder: (folder: FileFolder, mode?: 'move' | 'cascade') => Promise<void>;
  onMoveFile: (file: FileRecord, targetFolderId: string) => Promise<void>;
  onRefreshFiles?: () => Promise<void>;
  focusFolder?: { folderId: string; nonce: number } | null;
  onFolderOpen?: (folder: FileFolder, pathLabel: string) => void;
  onExternalLinkVisit?: (file: FileRecord) => void;
}

const FILE_DRAG_MIME = 'application/x-arcade-file-id';

function kindIcon(kind: FileKind) {
  if (kind === 'Image') return <FileImage className="w-5 h-5" style={{ color: 'var(--accent-secondary)' }} />;
  if (kind === 'Code') return <FileCode2 className="w-5 h-5" style={{ color: 'var(--accent-success)' }} />;
  if (kind === 'Word') return <FileText className="w-5 h-5" style={{ color: 'var(--accent-secondary)' }} />;
  if (kind === 'Link') return <Link2 className="w-5 h-5" style={{ color: 'var(--accent-warn)' }} />;
  return <FileText className="w-5 h-5" style={{ color: 'var(--accent-primary)' }} />;
}

interface FlatFolderOption {
  id: string;
  label: string;
  depth: number;
}

export function FilesView({
  files,
  folders,
  readOnly = false,
  driveConnected = false,
  onConnectDrive,
  onUploadFiles,
  onSaveMeta,
  onDelete,
  onSaveFolder,
  onDeleteFolder,
  onMoveFile,
  onRefreshFiles,
  focusFolder,
  onFolderOpen,
  onExternalLinkVisit,
}: FilesViewProps) {
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'All' | FileKind>('All');
  const [draggingDropzone, setDraggingDropzone] = useState(false);
  const [dropTargetFolderId, setDropTargetFolderId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    fileName: string;
    completedFiles: number;
    totalFiles: number;
    percent: number;
  } | null>(null);
  const [syncingList, setSyncingList] = useState(false);
  const [defaultSubject, setDefaultSubject] = useState('');
  const [defaultTags, setDefaultTags] = useState<string[]>([]);

  // Folder navigation state: '' = Vault Root, '__ALL__' = Flat view of all files across folders
  const [currentFolderId, setCurrentFolderId] = useState<string>(() => {
    if (readOnly) return '';
    try {
      return window.localStorage.getItem('arcadevault_active_folder') ?? '';
    } catch {
      return '';
    }
  });
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [mobileTreeOpen, setMobileTreeOpen] = useState(false);

  // Create / Rename folder modal/panel state
  const [folderModal, setFolderModal] = useState<{
    mode: 'create' | 'rename';
    parentId: string;
    editingFolder?: FileFolder;
  } | null>(null);
  const [folderNameInput, setFolderNameInput] = useState('');
  const [savingFolder, setSavingFolder] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);
  const [deleteFolderTarget, setDeleteFolderTarget] = useState<{
    folder: FileFolder;
    nestedFolders: number;
    nestedFiles: number;
  } | null>(null);
  const [deletingFolder, setDeletingFolder] = useState(false);
  const [deleteFileTarget, setDeleteFileTarget] = useState<FileRecord | null>(null);
  const [deletingFile, setDeletingFile] = useState(false);
  const [connectingDrive, setConnectingDrive] = useState(false);

  // Move file popover state
  const [movingFileId, setMovingFileId] = useState<string | null>(null);

  // Edit / Link form fields
  const [editing, setEditing] = useState<FileRecord | null>(null);
  const [linkModal, setLinkModal] = useState(false);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [notes, setNotes] = useState('');
  const [externalUrl, setExternalUrl] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [formFolderId, setFormFolderId] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Map folders by id and children
  const folderById = useMemo(() => {
    const map = new Map<string, FileFolder>();
    folders.forEach((f) => map.set(f.id, f));
    return map;
  }, [folders]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string, FileFolder[]>();
    for (const folder of folders) {
      const pid = folder.parentId && folderById.has(folder.parentId) && folder.parentId !== folder.id
        ? folder.parentId
        : '';
      const list = map.get(pid) ?? [];
      list.push(folder);
      map.set(pid, list);
    }
    for (const [, list] of map) {
      list.sort((a, b) => a.name.localeCompare(b.name));
    }
    return map;
  }, [folders, folderById]);

  // Direct and recursive file counts for each folder
  const { directFileCounts, recursiveFileCounts } = useMemo(() => {
    const direct = new Map<string, number>();
    for (const file of files) {
      const fid = file.folderId && folderById.has(file.folderId) ? file.folderId : '';
      direct.set(fid, (direct.get(fid) ?? 0) + 1);
    }

    const recursive = new Map<string, number>();
    const countBranch = (fid: string, visited: Set<string>): number => {
      if (recursive.has(fid)) return recursive.get(fid) ?? 0;
      if (visited.has(fid)) return 0;
      const nextVisited = new Set(visited);
      nextVisited.add(fid);
      let total = direct.get(fid) ?? 0;
      const subs = childrenByParent.get(fid) ?? [];
      for (const sub of subs) {
        total += countBranch(sub.id, nextVisited);
      }
      recursive.set(fid, total);
      return total;
    };

    countBranch('', new Set());
    for (const f of folders) {
      countBranch(f.id, new Set());
    }
    return { directFileCounts: direct, recursiveFileCounts: recursive };
  }, [files, folders, folderById, childrenByParent]);

  // Flattened indented options for dropdowns ("Move to..." and Edit form)
  const flatFolderOptions = useMemo<FlatFolderOption[]>(() => {
    const opts: FlatFolderOption[] = [{ id: '', label: 'Vault Root', depth: 0 }];
    const walk = (parentId: string, depth: number, visited: Set<string>) => {
      const children = childrenByParent.get(parentId) ?? [];
      for (const child of children) {
        if (visited.has(child.id)) continue;
        const nextVisited = new Set(visited);
        nextVisited.add(child.id);
        const prefix = depth > 0 ? `${'\u00A0\u00A0'.repeat(depth)}└ ` : '';
        opts.push({ id: child.id, label: `${prefix}${child.name}`, depth });
        walk(child.id, depth + 1, nextVisited);
      }
    };
    walk('', 0, new Set());
    return opts;
  }, [childrenByParent]);

  // Active folder (fallback to root if deleted)
  const activeFolderId =
    currentFolderId === '__ALL__'
      ? '__ALL__'
      : currentFolderId && folderById.has(currentFolderId)
        ? currentFolderId
        : '';

  // Breadcrumb trail for active folder
  const breadcrumbs = useMemo(() => {
    if (!activeFolderId || activeFolderId === '__ALL__') return [] as FileFolder[];
    const trail: FileFolder[] = [];
    const seen = new Set<string>();
    let cursor: string = activeFolderId;
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      const fld = folderById.get(cursor);
      if (!fld) break;
      trail.unshift(fld);
      cursor = fld.parentId;
    }
    return trail;
  }, [activeFolderId, folderById]);

  const getFolderPathLabel = (folderId?: string): string => {
    if (!folderId || !folderById.has(folderId)) return 'Vault Root';
    const names: string[] = [];
    const seen = new Set<string>();
    let cursor = folderId;
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      const fld = folderById.get(cursor);
      if (!fld) break;
      names.unshift(fld.name);
      cursor = fld.parentId;
    }
    return names.length > 0 ? names.join(' / ') : 'Vault Root';
  };

  const expandPathToFolder = (folderId: string) => {
    const toExpand: Record<string, boolean> = {};
    const seen = new Set<string>();
    let cursor = folderId;
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      toExpand[cursor] = true;
      cursor = folderById.get(cursor)?.parentId ?? '';
    }
    if (Object.keys(toExpand).length > 0) {
      setExpandedIds((prev) => ({ ...prev, ...toExpand }));
    }
  };

  const selectFolder = (folderId: string) => {
    setCurrentFolderId(folderId);
    if (!readOnly) {
      try {
        window.localStorage.setItem('arcadevault_active_folder', folderId);
      } catch {
        // ignore
      }
    }
    if (folderId && folderId !== '__ALL__') {
      expandPathToFolder(folderId);
      const fld = folderById.get(folderId);
      if (fld) {
        onFolderOpen?.(fld, getFolderPathLabel(folderId));
      }
    }
    setMovingFileId(null);
  };

  useEffect(() => {
    if (activeFolderId && activeFolderId !== '__ALL__') {
      expandPathToFolder(activeFolderId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFolderId, folders.length]);

  useEffect(() => {
    if (!focusFolder) return;
    setCurrentFolderId(focusFolder.folderId);
    if (!readOnly) {
      try {
        window.localStorage.setItem('arcadevault_active_folder', focusFolder.folderId);
      } catch {
        // ignore
      }
    }
    if (focusFolder.folderId && focusFolder.folderId !== '__ALL__') {
      expandPathToFolder(focusFolder.folderId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusFolder?.nonce]);

  const toggleExpand = (folderId: string) => {
    setExpandedIds((prev) => ({ ...prev, [folderId]: !prev[folderId] }));
  };

  const isSearchingOrFiltering = search.trim().length > 0 || kindFilter !== 'All';
  const showFlatAllFiles = activeFolderId === '__ALL__' || isSearchingOrFiltering;

  // Subfolders visible inside current folder
  const visibleSubfolders = useMemo(() => {
    if (showFlatAllFiles) return [] as FileFolder[];
    return childrenByParent.get(activeFolderId) ?? [];
  }, [showFlatAllFiles, childrenByParent, activeFolderId]);

  // Files visible in current view
  const filteredFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return files.filter((f) => {
      if (!showFlatAllFiles) {
        const fileFld = f.folderId && folderById.has(f.folderId) ? f.folderId : '';
        if (fileFld !== activeFolderId) return false;
      }
      if (kindFilter !== 'All' && f.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        f.title.toLowerCase().includes(q) ||
        f.fileName.toLowerCase().includes(q) ||
        f.subject.toLowerCase().includes(q) ||
        getFolderPathLabel(f.folderId).toLowerCase().includes(q) ||
        f.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [files, showFlatAllFiles, folderById, activeFolderId, kindFilter, search]);

  const activeUploadFolderId = activeFolderId === '__ALL__' ? '' : activeFolderId;

  const handleFiles = async (raw: FileList | File[] | null, targetFolderId = activeUploadFolderId) => {
    if (readOnly || !raw) return;
    const list = Array.from(raw);
    if (list.length === 0) return;
    setUploading(true);
    setUploadProgress({
      fileName: list[0].name,
      completedFiles: 0,
      totalFiles: list.length,
      percent: 0,
    });
    try {
      await onUploadFiles(list, defaultSubject.trim(), defaultTags, targetFolderId, (info) => {
        setUploadProgress(info);
      });
    } finally {
      setUploading(false);
      setUploadProgress(null);
    }
  };

  const handleDropOnFolder = async (e: React.DragEvent, targetFolderId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDropTargetFolderId(null);
    if (readOnly) return;

    const draggedFileId = e.dataTransfer.getData(FILE_DRAG_MIME);
    if (draggedFileId) {
      const targetFile = files.find((f) => f.id === draggedFileId);
      if (targetFile && (targetFile.folderId || '') !== targetFolderId) {
        await onMoveFile(targetFile, targetFolderId);
      }
      return;
    }

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await handleFiles(e.dataTransfer.files, targetFolderId);
    }
  };

  const openCreateFolder = (parentId = activeUploadFolderId) => {
    if (readOnly) return;
    setFolderModal({ mode: 'create', parentId });
    setFolderNameInput('');
    setFolderError(null);
  };

  const openRenameFolder = (folder: FileFolder) => {
    if (readOnly) return;
    setFolderModal({ mode: 'rename', parentId: folder.parentId, editingFolder: folder });
    setFolderNameInput(folder.name);
    setFolderError(null);
  };

  const handleSubmitFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderModal || readOnly) return;
    const trimmed = folderNameInput.trim();
    if (!trimmed) {
      setFolderError('Enter a folder name.');
      return;
    }
    setSavingFolder(true);
    setFolderError(null);
    try {
      const saved = await onSaveFolder({
        id: folderModal.mode === 'rename' ? folderModal.editingFolder?.id : undefined,
        name: trimmed,
        parentId: folderModal.parentId,
      });
      if (folderModal.mode === 'create') {
        if (folderModal.parentId) {
          setExpandedIds((prev) => ({ ...prev, [folderModal.parentId]: true }));
        }
        setCurrentFolderId(saved.id);
      }
      setFolderModal(null);
      setFolderNameInput('');
    } catch {
      setFolderError('Could not save folder. Try again.');
    } finally {
      setSavingFolder(false);
    }
  };

  const handleDeleteFolderClick = async (folder: FileFolder) => {
    if (readOnly) return;
    const descSet = new Set<string>([folder.id]);
    let added = true;
    while (added) {
      added = false;
      for (const f of folders) {
        if (f.parentId && descSet.has(f.parentId) && !descSet.has(f.id)) {
          descSet.add(f.id);
          added = true;
        }
      }
    }
    const nestedFolders = Math.max(0, descSet.size - 1);
    const nestedFiles = files.filter((f) => f.folderId && descSet.has(f.folderId)).length;

    setDeleteFolderTarget({ folder, nestedFolders, nestedFiles });
  };

  const confirmDeleteFolder = async (mode: 'move' | 'cascade') => {
    if (!deleteFolderTarget) return;
    const { folder } = deleteFolderTarget;
    setDeletingFolder(true);
    try {
      await onDeleteFolder(folder, mode);
      if (activeFolderId === folder.id || (mode === 'cascade' && !folderById.has(activeFolderId))) {
        setCurrentFolderId(folder.parentId || '');
      }
      setDeleteFolderTarget(null);
    } catch {
      // toast handled by parent
    } finally {
      setDeletingFolder(false);
    }
  };

  const openEdit = (record: FileRecord) => {
    if (readOnly) return;
    setEditing(record);
    setLinkModal(false);
    setTitle(record.title);
    setSubject(record.subject);
    setNotes(record.notes);
    setExternalUrl(record.externalUrl);
    setTags(record.tags);
    setFormFolderId(record.folderId && folderById.has(record.folderId) ? record.folderId : '');
    setError(null);
  };

  const openAddLink = () => {
    if (readOnly) return;
    setEditing(null);
    setLinkModal(true);
    setTitle('');
    setSubject(defaultSubject);
    setNotes('');
    setExternalUrl('');
    setTags(defaultTags);
    setFormFolderId(activeUploadFolderId);
    setError(null);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    if (!title.trim()) {
      setError('Give this paper or resource a title.');
      return;
    }
    if (externalUrl.trim() && !isSafeHttpUrl(externalUrl)) {
      setError('URL must start with http:// or https://');
      return;
    }
    if (editing) {
      await onSaveMeta({
        id: editing.id,
        title,
        fileName: editing.fileName,
        mimeType: editing.mimeType,
        kind: editing.kind,
        sizeBytes: editing.sizeBytes,
        subject,
        notes,
        tags,
        externalUrl,
        storageKey: editing.storageKey,
        folderId: formFolderId,
      });
    } else {
      await onSaveMeta({
        title,
        fileName: 'external-link',
        mimeType: 'text/uri-list',
        kind: 'Link',
        sizeBytes: 0,
        subject,
        notes,
        tags,
        externalUrl,
        storageKey: '',
        folderId: formFolderId,
      });
    }
    setEditing(null);
    setLinkModal(false);
  };

  // Recursive Tree Node renderer
  const renderTreeNodes = (parentId: string, depth: number, visited: Set<string>) => {
    const nodes = childrenByParent.get(parentId) ?? [];
    if (nodes.length === 0) return null;

    return (
      <div className="space-y-0.5">
        {nodes.map((folder) => {
          if (visited.has(folder.id)) return null;
          const nextVisited = new Set(visited);
          nextVisited.add(folder.id);
          const childFolders = childrenByParent.get(folder.id) ?? [];
          const hasChildren = childFolders.length > 0;
          const isExpanded = Boolean(expandedIds[folder.id]);
          const isActive = activeFolderId === folder.id;
          const isDropTarget = dropTargetFolderId === folder.id;
          const count = recursiveFileCounts.get(folder.id) ?? 0;

          return (
            <div key={folder.id}>
              <div
                onDragOver={(e) => {
                  if (readOnly) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setDropTargetFolderId(folder.id);
                }}
                onDragLeave={(e) => {
                  e.stopPropagation();
                  if (dropTargetFolderId === folder.id) setDropTargetFolderId(null);
                }}
                onDrop={(e) => void handleDropOnFolder(e, folder.id)}
                className="group flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer border"
                style={{
                  paddingLeft: `${Math.min(depth * 14 + 8, 72)}px`,
                  backgroundColor: isDropTarget
                    ? 'var(--accent-primary)'
                    : isActive
                      ? 'var(--bg-surface)'
                      : 'transparent',
                  color: isDropTarget
                    ? '#090D16'
                    : isActive
                      ? 'var(--accent-primary)'
                      : 'var(--text-main)',
                  borderColor: isActive || isDropTarget ? 'var(--accent-primary)' : 'transparent',
                }}
                onClick={() => selectFolder(folder.id)}
              >
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  {hasChildren ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleExpand(folder.id);
                      }}
                      aria-label={isExpanded ? `Collapse ${folder.name}` : `Expand ${folder.name}`}
                      className="p-0.5 rounded hover:opacity-75 shrink-0 cursor-pointer"
                    >
                      {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    </button>
                  ) : (
                    <span className="w-4 shrink-0" />
                  )}
                  {isActive || isExpanded ? (
                    <FolderOpen className="w-4 h-4 shrink-0" style={{ color: isDropTarget ? '#090D16' : 'var(--accent-warn)' }} />
                  ) : (
                    <Folder className="w-4 h-4 shrink-0" style={{ color: isDropTarget ? '#090D16' : 'var(--accent-warn)' }} />
                  )}
                  <span className="truncate font-semibold">{folder.name}</span>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  {!readOnly && (
                    <div className="hidden group-hover:flex items-center gap-0.5">
                      <button
                        type="button"
                        title={`New subfolder inside ${folder.name}`}
                        aria-label={`New subfolder inside ${folder.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          openCreateFolder(folder.id);
                        }}
                        className="p-1 rounded hover:opacity-75 cursor-pointer"
                        style={{ color: isDropTarget ? '#090D16' : 'var(--accent-primary)' }}
                      >
                        <FolderPlus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        title={`Rename ${folder.name}`}
                        aria-label={`Rename ${folder.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          openRenameFolder(folder);
                        }}
                        className="p-1 rounded hover:opacity-75 cursor-pointer"
                        style={{ color: isDropTarget ? '#090D16' : 'var(--text-muted)' }}
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        title={`Delete ${folder.name}`}
                        aria-label={`Delete ${folder.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteFolderClick(folder);
                        }}
                        className="p-1 rounded hover:opacity-75 cursor-pointer"
                        style={{ color: isDropTarget ? '#090D16' : 'var(--accent-danger)' }}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                  <span
                    className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded"
                    style={{
                      color: isDropTarget ? '#090D16' : 'var(--text-muted)',
                      backgroundColor: isDropTarget ? 'rgba(255,255,255,0.35)' : 'var(--bg-app)',
                    }}
                  >
                    {count}
                  </span>
                </div>
              </div>

              {hasChildren && isExpanded && renderTreeNodes(folder.id, depth + 1, nextVisited)}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="space-y-5 max-w-6xl">
      {/* Continuous Drop Zone — Upload Anytime Forever */}
      {!readOnly && (
        <section
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes(FILE_DRAG_MIME)) return;
            e.preventDefault();
            setDraggingDropzone(true);
          }}
          onDragLeave={() => setDraggingDropzone(false)}
          onDrop={(e) => {
            if (e.dataTransfer.types.includes(FILE_DRAG_MIME)) return;
            e.preventDefault();
            setDraggingDropzone(false);
            void handleFiles(e.dataTransfer.files, activeUploadFolderId);
          }}
          className="comic-panel p-5 sm:p-6 space-y-4 transition-colors"
          style={{
            borderColor: draggingDropzone ? 'var(--accent-primary)' : 'var(--ink)',
            backgroundColor: draggingDropzone ? 'var(--bg-surface)' : 'var(--bg-panel)',
          }}
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1.5 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <UploadCloud className="w-6 h-6" style={{ color: 'var(--accent-primary)' }} />
                <h2 className="font-display text-2xl sm:text-3xl font-bold">Drop Anything, Anytime</h2>
                <span
                  className="text-[11px] font-mono px-2 py-0.5 border"
                  style={{
                    borderColor: 'var(--border-color)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--accent-warn)',
                  }}
                >
                  Target: {getFolderPathLabel(activeUploadFolderId)}
                </span>
              </div>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                Upload PDFs, Word (.docx), screenshots (PNG/JPG), code files, or text directly into your{' '}
                <strong style={{ color: 'var(--text-main)' }}>Google Drive ArcadeVault folder</strong>—fast cross-device access.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {driveConnected ? (
                  <span
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 border"
                    style={{
                      borderColor: 'var(--accent-success)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--accent-success)',
                    }}
                  >
                    ● Google Drive Connected
                  </span>
                ) : (
                  onConnectDrive && (
                    <button
                      type="button"
                      disabled={connectingDrive}
                      onClick={async () => {
                        setConnectingDrive(true);
                        try {
                          await onConnectDrive();
                        } catch {
                          // toast handled by parent
                        } finally {
                          setConnectingDrive(false);
                        }
                      }}
                      className="comic-btn comic-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-2"
                    >
                      <span className="bg-white rounded-full p-0.5 inline-flex items-center justify-center shrink-0">
                        <svg className="w-3.5 h-3.5 block" viewBox="0 0 48 48" aria-hidden="true">
                          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                        </svg>
                      </span>
                      {connectingDrive ? 'Connecting Google Drive...' : 'Connect Google Drive'}
                    </button>
                  )
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <input
                ref={inputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  void handleFiles(e.target.files, activeUploadFolderId);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                disabled={uploading}
                className="comic-btn comic-btn-primary px-4 py-2 text-sm"
              >
                <UploadCloud className="w-4 h-4" />
                {uploading
                  ? `Uploading ${uploadProgress ? `${uploadProgress.percent}%` : '...'}`
                  : 'Choose Files'}
              </button>
              <button
                type="button"
                onClick={openAddLink}
                className="comic-btn comic-btn-secondary px-3.5 py-2 text-sm"
              >
                <Link2 className="w-4 h-4" />
                Add Link
              </button>
              <button
                type="button"
                onClick={() => openCreateFolder(activeUploadFolderId)}
                className="comic-btn comic-btn-secondary px-3.5 py-2 text-sm"
              >
                <FolderPlus className="w-4 h-4" />
                New Folder
              </button>
            </div>
          </div>

          {uploading && uploadProgress && (
            <div
              className="p-3 border-2 space-y-1.5"
              style={{ borderColor: 'var(--accent-primary)', backgroundColor: 'var(--bg-surface)' }}
            >
              <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                <span className="truncate">
                  Uploading {uploadProgress.totalFiles > 1 ? `(${uploadProgress.completedFiles}/${uploadProgress.totalFiles}) ` : ''}
                  {uploadProgress.fileName}
                </span>
                <span className="font-mono tabular-nums shrink-0" style={{ color: 'var(--accent-primary)' }}>
                  {uploadProgress.percent}%
                </span>
              </div>
              <div className="w-full h-2 overflow-hidden border" style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-app)' }}>
                <div
                  className="h-full transition-all duration-150"
                  style={{ width: `${Math.max(4, uploadProgress.percent)}%`, backgroundColor: 'var(--accent-primary)' }}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            <VoiceInput
              value={defaultSubject}
              onChange={setDefaultSubject}
              placeholder="Optional default subject for dropped files (e.g. DBMS)"
              maxLength={MAX_LEN.subject}
            />
            <TagEditor
              tags={defaultTags}
              onChange={setDefaultTags}
              placeholder="Optional default tags (e.g. midsem, 2026)"
            />
          </div>
        </section>
      )}

      {/* Search, Kind Filter, & Mobile Folder Tree Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 min-w-[220px]">
          <button
            type="button"
            onClick={() => setMobileTreeOpen((prev) => !prev)}
            className="lg:hidden comic-btn comic-btn-secondary px-3 py-2 text-xs shrink-0"
          >
            <FolderTree className="w-4 h-4" />
            Folders
          </button>
          <VoiceInput
            value={search}
            onChange={setSearch}
            placeholder="Search files, folders, subjects, or #tags..."
            className="flex-1 max-w-sm"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {onRefreshFiles && (
            <button
              type="button"
              disabled={syncingList}
              onClick={async () => {
                setSyncingList(true);
                try {
                  await onRefreshFiles();
                } finally {
                  setSyncingList(false);
                }
              }}
              title={readOnly ? 'Refresh shared files from Google Drive' : 'Refresh files from Google Drive vault'}
              className="comic-btn comic-btn-secondary px-3 py-1.5 text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingList ? 'animate-spin' : ''}`} />
              {syncingList ? (readOnly ? 'Refreshing...' : 'Syncing...') : (readOnly ? 'Refresh' : 'Sync')}
            </button>
          )}
          {(['All', ...FILE_KINDS] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKindFilter(k)}
              className={`comic-btn px-3 py-1.5 text-xs ${kindFilter === k ? 'comic-btn-primary' : 'comic-btn-secondary'}`}
            >
              {k}
            </button>
          ))}
        </div>
      </div>

      {/* Folder Create / Rename Modal Form */}
      {folderModal && !readOnly && (
        <form onSubmit={handleSubmitFolder} className="comic-panel p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FolderPlus className="w-5 h-5" style={{ color: 'var(--accent-warn)' }} />
              <h3 className="font-display text-xl font-bold">
                {folderModal.mode === 'create'
                  ? `New Folder inside "${getFolderPathLabel(folderModal.parentId)}"`
                  : `Rename Folder "${folderModal.editingFolder?.name}"`}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setFolderModal(null)}
              aria-label="Close folder modal"
              className="p-1 hover:opacity-75 cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <VoiceInput
              value={folderNameInput}
              onChange={setFolderNameInput}
              placeholder="Folder name (e.g. Sem 6, Operating Systems, Unit 2 PYQs)"
              maxLength={MAX_LEN.folderName}
              autoFocus
              className="flex-1"
            />
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setFolderModal(null)}
                className="comic-btn comic-btn-secondary px-4 py-2 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingFolder}
                className="comic-btn comic-btn-primary px-4 py-2 text-xs"
              >
                {savingFolder ? 'Saving...' : folderModal.mode === 'create' ? 'Create Folder' : 'Save Name'}
              </button>
            </div>
          </div>
          {folderError && (
            <p className="text-xs font-semibold" style={{ color: 'var(--accent-danger)' }}>
              {folderError}
            </p>
          )}
        </form>
      )}

      {/* Delete Folder Confirmation */}
      {deleteFolderTarget && !readOnly && (
        <div
          className="comic-panel p-4 sm:p-5 space-y-3"
          style={{ borderColor: 'var(--accent-danger)', backgroundColor: 'var(--bg-surface)' }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--accent-danger)' }}>
                Delete Folder "{deleteFolderTarget.folder.name}"
              </div>
              {deleteFolderTarget.nestedFolders === 0 && deleteFolderTarget.nestedFiles === 0 ? (
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                  Are you sure you want to delete the empty folder{' '}
                  <strong style={{ color: 'var(--text-main)' }}>"{deleteFolderTarget.folder.name}"</strong> from your
                  Google Drive vault?
                </p>
              ) : (
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                  This folder contains{' '}
                  {deleteFolderTarget.nestedFolders > 0 && (
                    <strong style={{ color: 'var(--text-main)' }}>
                      {deleteFolderTarget.nestedFolders} subfolder{deleteFolderTarget.nestedFolders === 1 ? '' : 's'}
                    </strong>
                  )}
                  {deleteFolderTarget.nestedFolders > 0 && deleteFolderTarget.nestedFiles > 0 ? ' and ' : ''}
                  {deleteFolderTarget.nestedFiles > 0 && (
                    <strong style={{ color: 'var(--text-main)' }}>
                      {deleteFolderTarget.nestedFiles} file{deleteFolderTarget.nestedFiles === 1 ? '' : 's'}
                    </strong>
                  )}
                  . Choose whether to permanently delete everything from your Google Drive vault or keep the contents one level up.
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={deletingFolder}
              onClick={() => setDeleteFolderTarget(null)}
              aria-label="Close delete folder dialog"
              className="p-1 hover:opacity-75 cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={deletingFolder}
              onClick={() => setDeleteFolderTarget(null)}
              className="comic-btn comic-btn-secondary px-3.5 py-2 text-xs"
            >
              Cancel
            </button>
            {(deleteFolderTarget.nestedFolders > 0 || deleteFolderTarget.nestedFiles > 0) && (
              <button
                type="button"
                disabled={deletingFolder}
                onClick={() => void confirmDeleteFolder('move')}
                className="comic-btn comic-btn-secondary px-3.5 py-2 text-xs"
              >
                Delete Folder Only (Keep Files)
              </button>
            )}
            <button
              type="button"
              disabled={deletingFolder}
              onClick={() => void confirmDeleteFolder('cascade')}
              className="comic-btn comic-btn-danger px-3.5 py-2 text-xs"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {deletingFolder
                ? 'Deleting...'
                : deleteFolderTarget.nestedFolders === 0 && deleteFolderTarget.nestedFiles === 0
                  ? 'Permanently Delete'
                  : 'Permanently Delete All'}
            </button>
          </div>
        </div>
      )}

      {/* Delete Single File Confirmation */}
      {deleteFileTarget && !readOnly && (
        <div
          className="comic-panel p-4 sm:p-5 space-y-3"
          style={{ borderColor: 'var(--accent-danger)', backgroundColor: 'var(--bg-surface)' }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--accent-danger)' }}>
                Delete "{deleteFileTarget.title}"
              </div>
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                {deleteFileTarget.storageKey?.startsWith('gdrive:')
                  ? 'This will permanently delete this file from your Google Drive and remove it from your vault index. This action cannot be undone.'
                  : 'This will permanently remove this file entry from your Google Drive vault index. This action cannot be undone.'}
              </p>
            </div>
            <button
              type="button"
              disabled={deletingFile}
              onClick={() => setDeleteFileTarget(null)}
              aria-label="Close delete file dialog"
              className="p-1 hover:opacity-75 cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={deletingFile}
              onClick={() => setDeleteFileTarget(null)}
              className="comic-btn comic-btn-secondary px-3.5 py-2 text-xs"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deletingFile}
              onClick={async () => {
                setDeletingFile(true);
                try {
                  await onDelete(deleteFileTarget);
                  setDeleteFileTarget(null);
                } catch {
                  // toast handled by parent
                } finally {
                  setDeletingFile(false);
                }
              }}
              className="comic-btn comic-btn-danger px-3.5 py-2 text-xs"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {deletingFile ? 'Deleting...' : 'Permanently Delete'}
            </button>
          </div>
        </div>
      )}

      {/* Edit / Add Drive Link Form */}
      {(editing || linkModal) && !readOnly && (
        <form onSubmit={handleSaveForm} className="comic-panel p-5 space-y-4">
          <h3 className="font-display text-2xl font-bold">{editing ? 'Edit File Details' : 'Add Paper / Resource Link'}</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <VoiceInput value={title} onChange={setTitle} placeholder="Title (e.g. OS Endsem 2025)" maxLength={MAX_LEN.fileTitle} />
            <VoiceInput value={subject} onChange={setSubject} placeholder="Subject" maxLength={MAX_LEN.subject} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <VoiceInput value={externalUrl} onChange={setExternalUrl} placeholder="Google Drive / OneDrive / web URL (https://...)" maxLength={MAX_LEN.url} type="url" />
            <label className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider shrink-0" style={{ color: 'var(--text-muted)' }}>
                Folder
              </span>
              <select
                value={formFolderId}
                onChange={(e) => setFormFolderId(e.target.value)}
                className="comic-input w-full px-3 py-2 text-sm"
              >
                {flatFolderOptions.map((opt) => (
                  <option key={opt.id || '__root__'} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <VoiceTextarea value={notes} onChange={setNotes} placeholder="Notes about this paper or resource..." rows={2} maxLength={MAX_LEN.fileNotes} />
          <TagEditor tags={tags} onChange={setTags} />
          {error && <p className="text-xs font-semibold" style={{ color: 'var(--accent-danger)' }}>{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => { setEditing(null); setLinkModal(false); }} className="comic-btn comic-btn-secondary px-4 py-2 text-xs">
              Cancel
            </button>
            <button type="submit" className="comic-btn comic-btn-primary px-4 py-2 text-xs">
              Save Details
            </button>
          </div>
        </form>
      )}

      {/* Explorer Split Layout: Folder Tree Sidebar + Folder Contents */}
      <div className="grid grid-cols-1 lg:grid-cols-[270px_1fr] gap-5 items-start">
        {/* Left Pane: Nested Folder Tree */}
        <aside className={`comic-panel p-4 space-y-3 ${mobileTreeOpen ? 'block' : 'hidden lg:block'}`}>
          <div className="flex items-center justify-between gap-2 pb-2 border-b-2" style={{ borderColor: 'var(--border-color)' }}>
            <div className="flex items-center gap-2">
              <FolderTree className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
              <h3 className="font-display text-lg font-bold">Folder Tree</h3>
            </div>
            {!readOnly && (
              <button
                type="button"
                onClick={() => openCreateFolder('')}
                title="Create top-level folder"
                className="comic-btn comic-btn-secondary px-2.5 py-1 text-[11px]"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                Root
              </button>
            )}
          </div>

          <div className="space-y-1">
            {/* All Files Flat View */}
            <button
              type="button"
              onClick={() => selectFolder('__ALL__')}
              className="w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer border"
              style={{
                backgroundColor: activeFolderId === '__ALL__' ? 'var(--bg-surface)' : 'transparent',
                color: activeFolderId === '__ALL__' ? 'var(--accent-primary)' : 'var(--text-main)',
                borderColor: activeFolderId === '__ALL__' ? 'var(--accent-primary)' : 'transparent',
              }}
            >
              <span className="flex items-center gap-2">
                <Layers className="w-4 h-4" style={{ color: 'var(--accent-secondary)' }} />
                All Files
              </span>
              <span
                className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded"
                style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-muted)' }}
              >
                {files.length}
              </span>
            </button>

            {/* Vault Root */}
            <div
              onDragOver={(e) => {
                if (readOnly) return;
                e.preventDefault();
                setDropTargetFolderId('');
              }}
              onDragLeave={() => {
                if (dropTargetFolderId === '') setDropTargetFolderId(null);
              }}
              onDrop={(e) => void handleDropOnFolder(e, '')}
              onClick={() => selectFolder('')}
              className="w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer border"
              style={{
                backgroundColor:
                  dropTargetFolderId === ''
                    ? 'var(--accent-primary)'
                    : activeFolderId === ''
                      ? 'var(--bg-surface)'
                      : 'transparent',
                color:
                  dropTargetFolderId === ''
                    ? '#090D16'
                    : activeFolderId === ''
                      ? 'var(--accent-primary)'
                      : 'var(--text-main)',
                borderColor:
                  activeFolderId === '' || dropTargetFolderId === '' ? 'var(--accent-primary)' : 'transparent',
              }}
            >
              <span className="flex items-center gap-2">
                <Home className="w-4 h-4" style={{ color: dropTargetFolderId === '' ? '#090D16' : 'var(--accent-primary)' }} />
                Vault Root
              </span>
              <span
                className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor: dropTargetFolderId === '' ? 'rgba(255,255,255,0.35)' : 'var(--bg-app)',
                  color: dropTargetFolderId === '' ? '#090D16' : 'var(--text-muted)',
                }}
              >
                {directFileCounts.get('') ?? 0}
              </span>
            </div>

            {/* Nested Folder Tree */}
            <div className="pt-1">
              {folders.length === 0 ? (
                <p className="text-[11px] px-2 py-2" style={{ color: 'var(--text-muted)' }}>
                  No folders yet. Create a folder and nest subfolders inside it.
                </p>
              ) : (
                renderTreeNodes('', 0, new Set())
              )}
            </div>
          </div>

          {!readOnly && folders.length > 0 && (
            <p className="text-[11px] pt-2 border-t leading-snug" style={{ borderColor: 'var(--border-color)', color: 'var(--text-muted)' }}>
              Tip: Drag any file card onto a folder in the tree to move it, or hover a folder to add a subfolder.
            </p>
          )}
        </aside>

        {/* Right Pane: Breadcrumb + Subfolders Grid + Files Grid */}
        <div className="space-y-4 min-w-0">
          {/* Breadcrumb & Current Folder Bar */}
          <div className="comic-panel px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <nav aria-label="Folder breadcrumbs" className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
              {activeFolderId === '__ALL__' ? (
                <span className="flex items-center gap-1.5" style={{ color: 'var(--accent-primary)' }}>
                  <Layers className="w-4 h-4" />
                  All Files Across Folders ({filteredFiles.length})
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => selectFolder('')}
                    className="flex items-center gap-1 hover:underline cursor-pointer"
                    style={{ color: activeFolderId === '' ? 'var(--accent-primary)' : 'var(--text-muted)' }}
                  >
                    <Home className="w-3.5 h-3.5" />
                    Vault Root
                  </button>
                  {breadcrumbs.map((crumb, idx) => {
                    const isLast = idx === breadcrumbs.length - 1;
                    return (
                      <span key={crumb.id} className="flex items-center gap-1.5">
                        <ChevronRight className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                        <button
                          type="button"
                          onClick={() => selectFolder(crumb.id)}
                          className="hover:underline cursor-pointer"
                          style={{ color: isLast ? 'var(--accent-primary)' : 'var(--text-muted)' }}
                        >
                          {crumb.name}
                        </button>
                      </span>
                    );
                  })}
                  {isSearchingOrFiltering && (
                    <span className="text-xs font-normal ml-2" style={{ color: 'var(--text-muted)' }}>
                      · Searching all folders
                    </span>
                  )}
                </>
              )}
            </nav>

            {!readOnly && activeFolderId !== '__ALL__' && (
              <button
                type="button"
                onClick={() => openCreateFolder(activeUploadFolderId)}
                className="comic-btn comic-btn-secondary px-3 py-1.5 text-xs"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                New Subfolder Here
              </button>
            )}
          </div>

          {/* Subfolders Grid inside current folder */}
          {visibleSubfolders.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider px-0.5" style={{ color: 'var(--text-muted)' }}>
                Folders ({visibleSubfolders.length})
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {visibleSubfolders.map((folder) => {
                  const subCount = (childrenByParent.get(folder.id) ?? []).length;
                  const totalFiles = recursiveFileCounts.get(folder.id) ?? 0;
                  const isDropTarget = dropTargetFolderId === folder.id;
                  return (
                    <div
                      key={folder.id}
                      onDragOver={(e) => {
                        if (readOnly) return;
                        e.preventDefault();
                        e.stopPropagation();
                        setDropTargetFolderId(folder.id);
                      }}
                      onDragLeave={(e) => {
                        e.stopPropagation();
                        if (dropTargetFolderId === folder.id) setDropTargetFolderId(null);
                      }}
                      onDrop={(e) => void handleDropOnFolder(e, folder.id)}
                      onClick={() => selectFolder(folder.id)}
                      className="comic-panel comic-card-interactive p-3.5 flex items-center justify-between gap-3 cursor-pointer transition-colors"
                      style={{
                        borderColor: isDropTarget ? 'var(--accent-primary)' : undefined,
                        backgroundColor: isDropTarget ? 'var(--bg-surface)' : undefined,
                      }}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <Folder className="w-6 h-6 shrink-0" style={{ color: 'var(--accent-warn)' }} />
                        <div className="min-w-0">
                          <p className="font-display font-bold text-base truncate">{folder.name}</p>
                          <p className="text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
                            {subCount > 0 ? `${subCount} folder${subCount > 1 ? 's' : ''} · ` : ''}
                            {totalFiles} file{totalFiles !== 1 ? 's' : ''}
                          </p>
                        </div>
                      </div>

                      {!readOnly && (
                        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            title={`New folder inside ${folder.name}`}
                            aria-label={`New folder inside ${folder.name}`}
                            onClick={() => openCreateFolder(folder.id)}
                            className="p-1.5 hover:opacity-75 cursor-pointer"
                            style={{ color: 'var(--accent-primary)' }}
                          >
                            <FolderPlus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title={`Rename ${folder.name}`}
                            aria-label={`Rename ${folder.name}`}
                            onClick={() => openRenameFolder(folder)}
                            className="p-1.5 hover:opacity-75 cursor-pointer"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title={`Delete ${folder.name}`}
                            aria-label={`Delete ${folder.name}`}
                            onClick={() => void handleDeleteFolderClick(folder)}
                            className="p-1.5 hover:opacity-75 cursor-pointer"
                            style={{ color: 'var(--accent-danger)' }}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Files List */}
          {filteredFiles.length === 0 ? (
            <div className="comic-panel p-8 sm:p-10 text-center space-y-2.5">
              <h3 className="font-display text-2xl font-bold">
                {visibleSubfolders.length > 0 ? 'No Files Directly in This Folder' : 'This Folder Is Empty'}
              </h3>
              <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--text-muted)' }}>
                {readOnly
                  ? 'No matching files in this folder.'
                  : 'Drop files above, add a Drive link, move files here from another folder, or create a subfolder inside this folder.'}
              </p>
              {!readOnly && activeFolderId !== '__ALL__' && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => openCreateFolder(activeUploadFolderId)}
                    className="comic-btn comic-btn-secondary px-3.5 py-2 text-xs"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    Create Folder Inside Here
                  </button>
                </div>
              )}
            </div>
          ) : (
            <section className="space-y-2.5">
              {visibleSubfolders.length > 0 && (
                <h3 className="text-xs font-bold uppercase tracking-wider px-0.5" style={{ color: 'var(--text-muted)' }}>
                  Files ({filteredFiles.length})
                </h3>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredFiles.map((file) => {
                  const isMoving = movingFileId === file.id;
                  const currentFileFolderId = file.folderId && folderById.has(file.folderId) ? file.folderId : '';
                  return (
                    <article
                      key={file.id}
                      draggable={!readOnly}
                      onDragStart={(e) => {
                        if (readOnly) return;
                        e.dataTransfer.setData(FILE_DRAG_MIME, file.id);
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      className="comic-panel comic-card-interactive p-5 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                          {kindIcon(file.kind)}
                          <span className="text-xs font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                            {file.kind} {file.sizeBytes > 0 ? `· ${formatBytes(file.sizeBytes)}` : ''}
                          </span>
                        </div>
                        <h3 className="font-display text-xl font-bold leading-snug">{file.title}</h3>
                        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          {file.storageKey?.startsWith('gdrive:')
                            ? 'Stored in Google Drive'
                            : readOnly
                              ? 'Linked online'
                              : (file.chunkCount ?? 0) > 0
                                ? 'Stored in cloud DB'
                                : file.storageKey
                                  ? 'Not synced yet'
                                  : 'Linked online'}
                          {file.subject ? ` · ${file.subject}` : ''}
                        </p>
                        {showFlatAllFiles && (
                          <button
                            type="button"
                            onClick={() => selectFolder(currentFileFolderId)}
                            className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 border hover:opacity-80 cursor-pointer"
                            style={{
                              borderColor: 'var(--border-color)',
                              backgroundColor: 'var(--bg-surface)',
                              color: 'var(--accent-warn)',
                            }}
                          >
                            <Folder className="w-3 h-3" />
                            {getFolderPathLabel(currentFileFolderId)}
                          </button>
                        )}
                        {file.notes && (
                          <p className="text-sm leading-relaxed line-clamp-2" style={{ color: 'var(--text-muted)' }}>
                            {file.notes}
                          </p>
                        )}
                        {file.tags.length > 0 && (
                          <p className="text-xs" style={{ color: 'var(--accent-primary)' }}>
                            {file.tags.slice(0, 4).map((t) => `#${t}`).join(' ')}
                          </p>
                        )}
                      </div>

                      {isMoving && !readOnly && (
                        <div className="p-2.5 border-2 space-y-1.5" style={{ borderColor: 'var(--accent-primary)', backgroundColor: 'var(--bg-surface)' }}>
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--accent-primary)' }}>
                              Move to folder
                            </span>
                            <button
                              type="button"
                              onClick={() => setMovingFileId(null)}
                              className="text-xs cursor-pointer"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              Cancel
                            </button>
                          </div>
                          <select
                            value={currentFileFolderId}
                            onChange={(e) => {
                              const nextFolder = e.target.value;
                              setMovingFileId(null);
                              if (nextFolder !== currentFileFolderId) {
                                void onMoveFile(file, nextFolder);
                              }
                            }}
                            className="comic-input w-full px-2.5 py-1.5 text-xs"
                          >
                            {flatFolderOptions.map((opt) => (
                              <option key={opt.id || '__root__'} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-2 border-t-2" style={{ borderColor: 'var(--border-color)' }}>
                        <div className="flex items-center gap-2">
                          {(() => {
                            const driveFallbackUrl = file.storageKey?.startsWith('gdrive:')
                              ? `https://drive.google.com/file/d/${encodeURIComponent(file.storageKey.slice('gdrive:'.length))}/view`
                              : '';
                            const openHref = file.externalUrl || driveFallbackUrl;
                            if (!openHref) return null;
                            return (
                              <a
                                href={openHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => onExternalLinkVisit?.(file)}
                                className="comic-btn comic-btn-primary px-3 py-1.5 text-xs"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                Open in Drive
                              </a>
                            );
                          })()}
                        </div>
                        {!readOnly && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setMovingFileId(isMoving ? null : file.id)}
                              title={`Move ${file.title} to folder`}
                              aria-label={`Move ${file.title} to folder`}
                              className="p-1.5 hover:opacity-75 cursor-pointer"
                              style={{ color: isMoving ? 'var(--accent-primary)' : 'var(--text-muted)' }}
                            >
                              <FolderInput className="w-3.5 h-3.5" />
                            </button>
                            <button type="button" onClick={() => openEdit(file)} aria-label={`Edit ${file.title}`} className="p-1.5 hover:opacity-75 cursor-pointer" style={{ color: 'var(--text-muted)' }}>
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button type="button" onClick={() => setDeleteFileTarget(file)} aria-label={`Delete ${file.title}`} className="p-1.5 hover:opacity-75 cursor-pointer" style={{ color: 'var(--accent-danger)' }}>
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
