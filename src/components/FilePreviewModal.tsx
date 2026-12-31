import { useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, RefreshCw, Trash2, X } from 'lucide-react';
import { formatBytes, getFileBlob } from '../lib/fileVault';
import type { FileRecord } from '../types';

interface FilePreviewModalProps {
  file: FileRecord | null;
  onClose: () => void;
  onReplace: (record: FileRecord, replacement: File) => Promise<void>;
  onDelete: (record: FileRecord) => Promise<void>;
}

export function FilePreviewModal({ file, onClose, onReplace, onDelete }: FilePreviewModalProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [missingOnDevice, setMissingOnDevice] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!file) return;
    let url: string | null = null;
    let active = true;

    const load = async () => {
      if (!file.storageKey) {
        setObjectUrl(null);
        setMissingOnDevice(true);
        return;
      }
      setLoading(true);
      setMissingOnDevice(false);
      try {
        const blob = await getFileBlob(file.storageKey);
        if (!active) return;
        if (blob) {
          url = URL.createObjectURL(blob);
          setObjectUrl(url);
        } else {
          setObjectUrl(null);
          setMissingOnDevice(true);
        }
      } catch {
        if (active) {
          setObjectUrl(null);
          setMissingOnDevice(true);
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
  }, [file]);

  if (!file) return null;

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
              {file.kind} · {file.fileName} · {formatBytes(file.sizeBytes)}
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

        <div className="flex-1 min-h-[340px] p-4 overflow-auto flex items-center justify-center" style={{ backgroundColor: 'var(--bg-recessed)' }}>
          {loading ? (
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading file preview...</p>
          ) : objectUrl && file.kind === 'Image' ? (
            <img
              src={objectUrl}
              alt={file.title}
              referrerPolicy="no-referrer"
              className="max-h-[62vh] max-w-full rounded-lg border-2 object-contain"
              style={{ borderColor: 'var(--ink)' }}
            />
          ) : objectUrl && file.kind === 'PDF' ? (
            <iframe
              src={objectUrl}
              title={file.title}
              className="w-full h-[62vh] rounded-lg border-2 bg-white"
              style={{ borderColor: 'var(--ink)' }}
            />
          ) : (
            <div className="max-w-md text-center space-y-3 p-6">
              <p className="text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                {missingOnDevice
                  ? 'This file index is synced to your account, while the raw file itself is stored on the device where you uploaded it. Replace it here or open your linked URL below.'
                  : 'Preview is ready to download below.'}
              </p>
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
          )}
        </div>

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
          <input
            ref={inputRef}
            type="file"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) {
                await onReplace(file, f);
                e.target.value = '';
              }
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="comic-btn comic-btn-secondary px-3 py-2 text-xs"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Replace File
            </button>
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
        </div>
      </div>
    </div>
  );
}
