import { useEffect, useMemo } from 'react';
import { CheckCircle2, ExternalLink, Pause, Play, Square, Volume2, X } from 'lucide-react';
import { useReadAloud } from '../hooks/useReadAloud';
import { blockToSpeechText, estimateReadTimeLabel, parseReaderBlocks } from '../lib/readerBlocks';
import type { ReaderItem } from '../types';

interface BlockReaderModalProps {
  item: ReaderItem | null;
  onClose: () => void;
  onMarkReviewed: (item: ReaderItem) => void;
  autoListen?: boolean;
  readOnly?: boolean;
}

export function BlockReaderModal({ item, onClose, onMarkReviewed, autoListen = false, readOnly = false }: BlockReaderModalProps) {
  const tts = useReadAloud();
  const blocks = useMemo(() => (item ? parseReaderBlocks(item.text) : []), [item]);
  const readTime = useMemo(() => (item ? estimateReadTimeLabel(item.text) : ''), [item]);
  const speechChunks = useMemo(() => blocks.map(blockToSpeechText), [blocks]);

  useEffect(() => {
    if (!item) {
      tts.stop();
      return;
    }
    if (autoListen && tts.supported && speechChunks.length > 0) {
      tts.play(speechChunks, 0);
    }
    return () => {
      tts.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, autoListen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        tts.stop();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, tts]);

  if (!item) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
      style={{ backgroundColor: 'rgba(5, 7, 13, 0.72)' }}
      onClick={() => {
        tts.stop();
        onClose();
      }}
    >
      <div
        className="comic-panel w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="px-6 py-4 flex items-start justify-between gap-4 border-b-2"
          style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-surface)' }}
        >
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              <span>{item.kicker}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{readTime}</span>
            </div>
            <h2 className="font-display text-2xl font-bold leading-tight text-balance">{item.title}</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              tts.stop();
              onClose();
            }}
            aria-label="Close reader"
            className="comic-btn comic-btn-secondary w-9 h-9 p-0 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Read Aloud Toolbar */}
        <div
          className="px-6 py-3 flex flex-wrap items-center justify-between gap-3 border-b-2"
          style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-recessed)' }}
        >
          <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
            <Volume2 className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
            <span>{tts.supported ? 'Read Aloud' : 'Read Aloud unavailable in this browser'}</span>
          </div>
          {tts.supported && (
            <div className="flex items-center gap-2">
              {!tts.isSpeaking ? (
                <button
                  type="button"
                  onClick={() => tts.play(speechChunks, 0)}
                  className="comic-btn comic-btn-primary px-3 py-1.5 text-xs"
                >
                  <Play className="w-3.5 h-3.5" />
                  Listen
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={tts.togglePause}
                    className="comic-btn comic-btn-primary px-3 py-1.5 text-xs"
                  >
                    {tts.isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                    {tts.isPaused ? 'Resume' : 'Pause'}
                  </button>
                  <button
                    type="button"
                    onClick={tts.stop}
                    className="comic-btn comic-btn-secondary px-3 py-1.5 text-xs"
                  >
                    <Square className="w-3.5 h-3.5" />
                    Stop
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={tts.cycleRate}
                className="comic-btn comic-btn-secondary px-2.5 py-1.5 text-xs font-mono tabular-nums"
              >
                {tts.rate}x
              </button>
            </div>
          )}
        </div>

        {/* Bite-Sized Highlighted Blocks */}
        <div className="p-6 overflow-y-auto space-y-4">
          {blocks.map((block, idx) => {
            const isActive = tts.isSpeaking && tts.activeIndex === idx;
            const ringStyle = isActive
              ? { boxShadow: '0 0 0 2px var(--accent-primary)', backgroundColor: 'var(--bg-surface)' }
              : {};

            if (block.type === 'hook') {
              return (
                <div
                  key={idx}
                  className="p-4 rounded-xl border-2 text-base font-medium leading-relaxed"
                  style={{
                    borderColor: 'var(--ink)',
                    backgroundColor: 'var(--bg-surface)',
                    ...ringStyle,
                  }}
                >
                  {block.text}
                </div>
              );
            }

            if (block.type === 'key') {
              return (
                <div
                  key={idx}
                  className="p-4 rounded-xl border-2 text-sm leading-relaxed"
                  style={{
                    borderColor: 'var(--accent-warn)',
                    backgroundColor: 'var(--bg-recessed)',
                    ...ringStyle,
                  }}
                >
                  <div className="text-xs font-display font-bold mb-1" style={{ color: 'var(--accent-warn)' }}>
                    Key Takeaway
                  </div>
                  <p>{block.text}</p>
                </div>
              );
            }

            if (block.type === 'bullets') {
              return (
                <div
                  key={idx}
                  className="p-4 rounded-xl border-2 space-y-2.5"
                  style={{
                    borderColor: 'var(--ink)',
                    backgroundColor: 'var(--bg-recessed)',
                    ...ringStyle,
                  }}
                >
                  {block.items.map((line, i) => (
                    <div key={i} className="flex items-start gap-3 text-sm leading-relaxed">
                      <span
                        className="font-mono font-bold text-xs mt-0.5 shrink-0 w-5 h-5 rounded flex items-center justify-center"
                        style={{ backgroundColor: 'var(--accent-primary)', color: 'var(--text-on-accent)' }}
                      >
                        {i + 1}
                      </span>
                      <span>{line}</span>
                    </div>
                  ))}
                </div>
              );
            }

            if (block.type === 'code') {
              return (
                <pre
                  key={idx}
                  className="p-4 rounded-xl border-2 font-mono text-xs overflow-x-auto leading-relaxed"
                  style={{
                    borderColor: 'var(--ink)',
                    backgroundColor: 'var(--bg-recessed)',
                    color: 'var(--accent-primary)',
                  }}
                >
                  <code>{block.text}</code>
                </pre>
              );
            }

            return (
              <p
                key={idx}
                className="text-[15px] leading-relaxed p-2 rounded-lg transition-colors"
                style={{ color: 'var(--text-main)', ...ringStyle }}
              >
                {block.text}
              </p>
            );
          })}

          {item.tags.length > 0 && (
            <div className="pt-2 flex flex-wrap items-center gap-3 text-xs" style={{ color: 'var(--text-muted)' }}>
              {item.tags.map((t) => (
                <span key={t}>#{t}</span>
              ))}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div
          className="px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-t-2"
          style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-surface)' }}
        >
          <div>
            {item.link && (
              <a
                href={item.link}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold hover:underline"
                style={{ color: 'var(--accent-primary)' }}
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open Reference Link
              </a>
            )}
          </div>
          <div className="flex items-center gap-2">
            {readOnly ? (
              <button
                type="button"
                onClick={() => {
                  tts.stop();
                  onClose();
                }}
                className="comic-btn comic-btn-primary px-4 py-2 text-xs"
              >
                Done Reading
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onMarkReviewed(item);
                  tts.stop();
                  onClose();
                }}
                className="comic-btn comic-btn-primary px-4 py-2 text-xs"
              >
                <CheckCircle2 className="w-4 h-4" />
                Mark Read (+15 XP)
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
