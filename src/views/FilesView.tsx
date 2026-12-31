import { useMemo, useRef, useState } from 'react';
import {
  ExternalLink,
  Eye,
  FileCode2,
  FileImage,
  FileText,
  Link2,
  Pencil,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { TagEditor } from '../components/TagEditor';
import { VoiceInput, VoiceTextarea } from '../components/VoiceField';
import { formatBytes } from '../lib/fileVault';
import {
  FILE_KINDS,
  isSafeHttpUrl,
  MAX_LEN,
  type FileKind,
  type FileRecord,
} from '../types';

interface FilesViewProps {
  files: FileRecord[];
  onUploadFiles: (fileList: File[], defaultSubject: string, defaultTags: string[]) => Promise<void>;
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
  }) => Promise<FileRecord>;
  onPreview: (record: FileRecord) => void;
  onDelete: (record: FileRecord) => Promise<void>;
}

function kindIcon(kind: FileKind) {
  if (kind === 'Image') return <FileImage className="w-5 h-5" style={{ color: 'var(--accent-secondary)' }} />;
  if (kind === 'Code') return <FileCode2 className="w-5 h-5" style={{ color: 'var(--accent-success)' }} />;
  if (kind === 'Link') return <Link2 className="w-5 h-5" style={{ color: 'var(--accent-warn)' }} />;
  return <FileText className="w-5 h-5" style={{ color: 'var(--accent-primary)' }} />;
}

export function FilesView({ files, onUploadFiles, onSaveMeta, onPreview, onDelete }: FilesViewProps) {
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'All' | FileKind>('All');
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [defaultSubject, setDefaultSubject] = useState('');
  const [defaultTags, setDefaultTags] = useState<string[]>([]);
  const [editing, setEditing] = useState<FileRecord | null>(null);
  const [linkModal, setLinkModal] = useState(false);

  // Edit / Link form fields
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [notes, setNotes] = useState('');
  const [externalUrl, setExternalUrl] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return files.filter((f) => {
      if (kindFilter !== 'All' && f.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        f.title.toLowerCase().includes(q) ||
        f.fileName.toLowerCase().includes(q) ||
        f.subject.toLowerCase().includes(q) ||
        f.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [files, search, kindFilter]);

  const handleFiles = async (raw: FileList | File[] | null) => {
    if (!raw) return;
    const list = Array.from(raw);
    if (list.length === 0) return;
    setUploading(true);
    try {
      await onUploadFiles(list, defaultSubject.trim(), defaultTags);
    } finally {
      setUploading(false);
    }
  };

  const openEdit = (record: FileRecord) => {
    setEditing(record);
    setLinkModal(false);
    setTitle(record.title);
    setSubject(record.subject);
    setNotes(record.notes);
    setExternalUrl(record.externalUrl);
    setTags(record.tags);
    setError(null);
  };

  const openAddLink = () => {
    setEditing(null);
    setLinkModal(true);
    setTitle('');
    setSubject('');
    setNotes('');
    setExternalUrl('');
    setTags([]);
    setError(null);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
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
      });
    }
    setEditing(null);
    setLinkModal(false);
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Continuous Drop Zone — Upload Anytime Forever */}
      <section
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void handleFiles(e.dataTransfer.files);
        }}
        className="comic-panel p-6 sm:p-7 space-y-4 transition-colors"
        style={{
          borderColor: dragging ? 'var(--accent-primary)' : 'var(--ink)',
          backgroundColor: dragging ? 'var(--bg-surface)' : 'var(--bg-panel)',
        }}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex items-center gap-2">
              <UploadCloud className="w-6 h-6" style={{ color: 'var(--accent-primary)' }} />
              <h2 className="font-display text-2xl sm:text-3xl font-bold">Drop Anything, Anytime</h2>
            </div>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              Upload past question papers (PDF), whiteboard screenshots (PNG/JPG), code files (auto-imported into Lab Vault), or `.txt`/`.md` notes (auto-imported into Notes). Keep adding, replacing, or deleting files all semester.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <input
              ref={inputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                void handleFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={uploading}
              className="comic-btn comic-btn-primary px-4 py-2.5 text-sm"
            >
              <UploadCloud className="w-4 h-4" />
              {uploading ? 'Uploading...' : 'Choose Files'}
            </button>
            <button
              type="button"
              onClick={openAddLink}
              className="comic-btn comic-btn-secondary px-4 py-2.5 text-sm"
            >
              <Link2 className="w-4 h-4" />
              Add Drive Link
            </button>
          </div>
        </div>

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

      {/* Search & Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <VoiceInput
          value={search}
          onChange={setSearch}
          placeholder="Search papers, images, subjects, or #tags..."
          className="flex-1 min-w-[220px] max-w-sm"
        />
        <div className="flex flex-wrap items-center gap-1.5">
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

      {/* Edit / Add Drive Link Form */}
      {(editing || linkModal) && (
        <form onSubmit={handleSaveForm} className="comic-panel p-5 space-y-4">
          <h3 className="font-display text-2xl font-bold">{editing ? 'Edit File Details' : 'Add Paper / Resource Link'}</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <VoiceInput value={title} onChange={setTitle} placeholder="Title (e.g. OS Endsem 2025)" maxLength={MAX_LEN.fileTitle} />
            <VoiceInput value={subject} onChange={setSubject} placeholder="Subject" maxLength={MAX_LEN.subject} />
          </div>
          <VoiceInput value={externalUrl} onChange={setExternalUrl} placeholder="Google Drive / OneDrive / web URL (https://...)" maxLength={MAX_LEN.url} type="url" />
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

      {/* Files List */}
      {filtered.length === 0 ? (
        <div className="comic-panel p-10 text-center space-y-2">
          <h3 className="font-display text-2xl font-bold">Locker Is Empty</h3>
          <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--text-muted)' }}>
            Drop PDFs, question papers, screenshots, code, or text files above. Code and text sync directly into your cloud hubs; PDFs and images stay ready for instant preview on this device with cloud-synced metadata.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filtered.map((file) => (
            <article key={file.id} className="comic-panel comic-card-interactive p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  {kindIcon(file.kind)}
                  <span className="text-xs font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {file.kind} {file.sizeBytes > 0 ? `· ${formatBytes(file.sizeBytes)}` : ''}
                  </span>
                </div>
                <h3 className="font-display text-xl font-bold leading-snug">{file.title}</h3>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {file.storageKey ? 'Saved on this device' : 'Linked online'}
                  {file.subject ? ` · ${file.subject}` : ''}
                </p>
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

              <div className="flex items-center justify-between gap-2 pt-2 border-t-2" style={{ borderColor: 'var(--border-color)' }}>
                <div className="flex items-center gap-2">
                  {file.storageKey && (
                    <button type="button" onClick={() => onPreview(file)} className="comic-btn comic-btn-primary px-3 py-1.5 text-xs">
                      <Eye className="w-3.5 h-3.5" />
                      Open
                    </button>
                  )}
                  {file.externalUrl && (
                    <a
                      href={file.externalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="comic-btn comic-btn-secondary px-3 py-1.5 text-xs"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Link
                    </a>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => openEdit(file)} aria-label={`Edit ${file.title}`} className="p-1.5 hover:opacity-75 cursor-pointer" style={{ color: 'var(--text-muted)' }}>
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" onClick={() => void onDelete(file)} aria-label={`Delete ${file.title}`} className="p-1.5 hover:opacity-75 cursor-pointer" style={{ color: 'var(--accent-danger)' }}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
