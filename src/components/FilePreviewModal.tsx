import { useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, RefreshCw, Trash2, X } from 'lucide-react';
import { loadCloudFileBlob } from '../lib/db';
import { formatBytes, getFileBlob, saveFileBlob } from '../lib/fileVault';
import type { FileRecord } from '../types';

interface FilePreviewModalProps {
  file: FileRecord | null;
  readOnly?: boolean;
  onClose: () => void;
  onReplace: (record: FileRecord, replacement: File) => Promise<void>;
  onDelete: (record: FileRecord) => Promise<void>;
}

export function FilePreviewModal({
  file,
  readOnly = false,
  onClose,
  onReplace,
  onDelete,
}: FilePreviewModalProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [missingOnDevice, setMissingOnDevice] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [replaceError, setReplaceError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setReplaceError(null);
  }, [file?.id]);

  useEffect(() => {
    if (!file) return;
    let url: string | null = null;
    let active = true;

    const load = async () => {
      if (!file.storageKey && !file.chunkCount) {
        setObjectUrl(null);
        setMissingOnDevice(true);
        setCloudError(null);
        return;
      }
      setLoading(true);
      setMissingOnDevice(false);
      setCloudError(null);
      try {
        // 1. Check fast local device cache first (skip cache when user explicitly hits Retry)
        let blob =
          reloadNonce === 0 && file.storageKey
            ? await getFileBlob(file.storageKey).catch(() => null)
            : null;

        // 2. Fallback to cloud Firestore chunks so any device (PC, mobile, shared link) can open it
        if (!blob && file.ownerId && file.id) {
          blob = await loadCloudFileBlob(file.ownerId, file.id, file.mimeType);
          if (blob && file.storageKey) {
            void saveFileBlob(file.storageKey, blob).catch(() => undefined);
          }
        }

        if (!active) return;
        if (blob) {
          url = URL.createObjectURL(blob);
          setObjectUrl(url);
        } else {
          setObjectUrl(null);
          setMissingOnDevice(true);
        }
      } catch (err) {
        if (active) {
          setObjectUrl(null);
          setMissingOnDevice(true);
          let detail = err instanceof Error ? err.message : 'Could not fetch file from cloud.';
          try {
            const parsed = JSON.parse(detail) as { error?: string };
            if (parsed.error) detail = parsed.error;
          } catch {
            // plain message
          }
          setCloudError(detail);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file, reloadNonce]);

  if (!file) return null;

  const isSyncedInCloud = (file.chunkCount ?? 0) > 0;

  const handleDownload = () => {
    if (!objectUrl) return;
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = file.fileName || `${file.title}`;
    a.click();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(5, 7, 13, 0.78)' }}
      onClick={onClose}
    >
      <div
        className="comic-panel w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-4 flex items-start justify-between gap-4 border-b-2"
          style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-surface)' }}
        >
          <div className="min-w-0">
            <h2 className="font-display text-xl font-bold truncate">{file.title}</h2>
            <p className="text-xs font-mono tabular-nums truncate" style={{ color: 'var(--text-muted)' }}>
              {file.kind} · {file.fileName} · {formatBytes(file.sizeBytes)} ·{' '}
              <span style={{ color: isSyncedInCloud ? 'var(--accent-success)' : 'var(--accent-warn)' }}>
                {isSyncedInCloud ? `Cloud synced (${file.chunkCount} chunk${file.chunkCount === 1 ? '' : 's'})` : 'Local device index'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="comic-btn comic-btn-secondary w-9 h-9 p-0 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-[340px] p-4 overflow-auto flex flex-col items-center justify-center gap-3" style={{ backgroundColor: 'var(--bg-recessed)' }}>
          {loading ? (
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading file from cloud...</p>
          ) : objectUrl && file.kind === 'Image' ? (
            <img
              src={objectUrl}
              alt={file.title}
              referrerPolicy="no-referrer"
              className="max-h-[62vh] max-w-full rounded-lg border-2 object-contain"
              style={{ borderColor: 'var(--ink)' }}
            />
          ) : objectUrl && file.kind === 'PDF' ? (
            <>
              <iframe
                src={objectUrl}
                title={file.title}
                className="w-full h-[58vh] rounded-lg border-2 bg-white"
                style={{ borderColor: 'var(--ink)' }}
              />
              <div className="flex flex-wrap items-center justify-center gap-2">
                <a
                  href={objectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="comic-btn comic-btn-secondary px-3.5 py-1.5 text-xs"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open PDF Fullscreen
                </a>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="comic-btn comic-btn-primary px-3.5 py-1.5 text-xs"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download PDF
                </button>
              </div>
            </>
          ) : (
            <div className="max-w-md text-center space-y-3 p-6">
              <p className="text-sm leading-relaxed" style={{ color: cloudError ? 'var(--accent-danger)' : 'var(--text-muted)' }}>
                {cloudError
                  ? `Cloud download error: ${cloudError}`
                  : missingOnDevice && isSyncedInCloud
                    ? 'This file is marked as synced in the cloud, but its binary chunks were not found yet. Tap Retry Cloud Sync below, or use Replace File to re-upload it.'
                    : missingOnDevice
                      ? 'This older file was uploaded before cloud file storage was enabled, so its raw data only lives on the original upload device. Replace it once to sync it to the cloud for every device.'
                      : 'Preview is ready to download below.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {(cloudError || isSyncedInCloud || file.storageKey) && (
                  <button
                    type="button"
                    onClick={() => setReloadNonce((n) => n + 1)}
                    className="comic-btn comic-btn-secondary px-4 py-2 text-xs"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry Cloud Sync
                  </button>
                )}
                {file.externalUrl && (
                  <a
                    href={file.externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="comic-btn comic-btn-primary px-4 py-2 text-xs"
                  >
                    <ExternalLink className="w-4 h-4" />
                    Open Linked File
                  </a>
                )}
              </div>
            </div>
          )}
        </div>

        {replaceError && (
          <div className="px-5 py-2.5 text-xs font-semibold border-t-2" style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-panel)', color: 'var(--accent-danger)' }}>
            Sync failed: {replaceError}
          </div>
        )}

        {file.notes && (
          <div className="px-5 py-3 text-sm border-t-2" style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-panel)' }}>
            <span className="font-semibold">Notes: </span>
            <span style={{ color: 'var(--text-muted)' }}>{file.notes}</span>
          </div>
        )}

        <div
          className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-t-2"
          style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-surface)' }}
        >
          {!readOnly && (
            <input
              ref={inputRef}
              type="file"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) {
                  setReplacing(true);
                  setReplaceError(null);
                  try {
                    await onReplace(file, f);
                    setReloadNonce((n) => n + 1);
                  } catch (err) {
                    setReplaceError(err instanceof Error ? err.message : 'Could not sync file to cloud.');
                  } finally {
                    setReplacing(false);
                    e.target.value = '';
                  }
                }
              }}
            />
          )}
          <div className="flex flex-wrap items-center gap-2">
            {!readOnly && (
              <button
                type="button"
                disabled={replacing}
                onClick={() => inputRef.current?.click()}
                className="comic-btn comic-btn-secondary px-3 py-2 text-xs"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${replacing ? 'animate-spin' : ''}`} />
                {replacing ? 'Syncing...' : 'Replace File'}
              </button>
            )}
            {objectUrl && (
              <button
                type="button"
                onClick={handleDownload}
                className="comic-btn comic-btn-primary px-3 py-2 text-xs"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </button>
            )}
          </div>
          {!readOnly && (
            <button
              type="button"
              onClick={async () => {
                await onDelete(file);
                onClose();
              }}
              className="comic-btn comic-btn-danger px-3 py-2 text-xs"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
