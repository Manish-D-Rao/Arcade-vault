import { useEffect, useRef, useState } from 'react';
import { ExternalLink, ImagePlus, Plus, Trash2 } from 'lucide-react';
import { BugZapSnake, SyntaxMemoryFlip } from '../components/MiniGames';
import { VoiceInput, VoiceTextarea } from '../components/VoiceField';
import { getFileBlob, makeStorageKey, saveFileBlob, stripExtension } from '../lib/fileVault';
import { FUN_KINDS, isSafeHttpUrl, MAX_LEN, type FunItem, type FunKind } from '../types';
import FUN_BANNER_URL from '../assets/images/fun_corner_banner_1798729707127.jpg';

interface FunCornerViewProps {
  items: FunItem[];
  bestSnakeScore: number;
  bestMemoryMoves: number;
  onSaveItem: (item: {
    id?: string;
    title: string;
    kind: FunKind;
    content: string;
    url: string;
    storageKey?: string;
    tag: string;
  }) => Promise<FunItem>;
  onDeleteItem: (item: FunItem) => Promise<void>;
  onSnakeScore: (score: number) => void;
  onMemoryComplete: (moves: number) => void;
  readOnly?: boolean;
}

function LocalMemeImage({ storageKey, alt }: { storageKey: string; alt: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    let active = true;
    void getFileBlob(storageKey).then((blob) => {
      if (!active || !blob) return;
      url = URL.createObjectURL(blob);
      setSrc(url);
    });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [storageKey]);

  if (!src) {
    return (
      <div className="h-36 rounded-lg border-2 flex items-center justify-center text-xs" style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-recessed)', color: 'var(--text-muted)' }}>
        Saved on uploading device
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      className="w-full max-h-56 object-cover rounded-lg border-2"
      style={{ borderColor: 'var(--ink)' }}
    />
  );
}

export function FunCornerView({
  items,
  bestSnakeScore,
  bestMemoryMoves,
  onSaveItem,
  onDeleteItem,
  onSnakeScore,
  onMemoryComplete,
  readOnly = false,
}: FunCornerViewProps) {
  const [activeGame, setActiveGame] = useState<'snake' | 'memory'>('snake');
  const [formOpen, setFormOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<FunKind>('Meme Note');
  const [content, setContent] = useState('');
  const [url, setUrl] = useState('');
  const [tag, setTag] = useState('Chill');
  const [error, setError] = useState<string | null>(null);
  const [bannerFailed, setBannerFailed] = useState(false);
  const [guestSnakeBest, setGuestSnakeBest] = useState(0);
  const [guestMemoryBest, setGuestMemoryBest] = useState(0);
  const imgRef = useRef<HTMLInputElement | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Give it a title first.');
      return;
    }
    if (url.trim() && !isSafeHttpUrl(url)) {
      setError('URL must start with http:// or https://');
      return;
    }
    await onSaveItem({ title, kind, content, url, tag });
    setTitle('');
    setContent('');
    setUrl('');
    setTag('Chill');
    setError(null);
    setFormOpen(false);
  };

  const handleUploadMeme = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    for (const file of files) {
      const storageKey = makeStorageKey('meme');
      await saveFileBlob(storageKey, file);
      await onSaveItem({
        title: stripExtension(file.name) || 'Saved Meme',
        kind: 'Image',
        content: '',
        url: '',
        storageKey,
        tag: 'Memes',
      });
    }
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Custom Generated Banner */}
      <section className="comic-panel overflow-hidden relative min-h-[168px] flex items-end">
        {!bannerFailed ? (
          <img
            src={FUN_BANNER_URL}
            alt="Retro comic arcade joystick, pixel snake, and headphones banner"
            referrerPolicy="no-referrer"
            onError={() => setBannerFailed(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <div className="absolute inset-0" style={{ background: 'linear-gradient(135deg, var(--bg-surface), var(--bg-recessed))' }} />
        )}
        <div
          className="absolute inset-0"
          style={{ background: 'linear-gradient(to top, rgba(9, 12, 22, 0.92), rgba(9, 12, 22, 0.35), transparent)' }}
        />
        <div className="relative z-10 p-6 flex flex-wrap items-end justify-between gap-4 w-full">
          <div className="space-y-1 text-white">
            <h2 className="font-display text-3xl font-bold">Fun Corner</h2>
            <p className="text-sm text-slate-200 max-w-lg">
              Quick brain breaks, high scores, playlists, memes, and campus links—right next to your study desk.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setActiveGame('snake')} className={`comic-btn px-3 py-1.5 text-xs ${activeGame === 'snake' ? 'comic-btn-primary' : 'comic-btn-secondary'}`}>
              Bug-Zap Snake
            </button>
            <button type="button" onClick={() => setActiveGame('memory')} className={`comic-btn px-3 py-1.5 text-xs ${activeGame === 'memory' ? 'comic-btn-primary' : 'comic-btn-secondary'}`}>
              Memory Flip
            </button>
          </div>
        </div>
      </section>

      {/* Active Mini-Game */}
      {activeGame === 'snake' ? (
        <BugZapSnake
          readOnly={readOnly}
          bestScore={readOnly ? guestSnakeBest : bestSnakeScore}
          onScoreSubmit={(score) => {
            if (readOnly) {
              setGuestSnakeBest((prev) => Math.max(prev, score));
            } else {
              onSnakeScore(score);
            }
          }}
        />
      ) : (
        <SyntaxMemoryFlip
          readOnly={readOnly}
          bestMoves={readOnly ? guestMemoryBest : bestMemoryMoves}
          onComplete={(moves) => {
            if (readOnly) {
              setGuestMemoryBest((prev) => (prev === 0 || moves < prev ? moves : prev));
            } else {
              onMemoryComplete(moves);
            }
          }}
        />
      )}

      {/* Memes & Links Stash */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-2xl font-bold">Memes, Playlists & Links</h3>
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={imgRef}
                type="file"
                multiple
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  void handleUploadMeme(e.target.files);
                  e.target.value = '';
                }}
              />
              <button type="button" onClick={() => imgRef.current?.click()} className="comic-btn comic-btn-secondary px-3.5 py-2 text-xs">
                <ImagePlus className="w-3.5 h-3.5" />
                Upload Meme Image
              </button>
              <button type="button" onClick={() => setFormOpen((o) => !o)} className="comic-btn comic-btn-primary px-4 py-2 text-xs">
                <Plus className="w-4 h-4" />
                Add Stash Item
              </button>
            </div>
          )}
        </div>

        {!readOnly && formOpen && (
          <form onSubmit={handleSubmit} className="comic-panel p-5 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <VoiceInput value={title} onChange={setTitle} placeholder="Title" maxLength={MAX_LEN.title} className="sm:col-span-2" />
              <select value={kind} onChange={(e) => setKind(e.target.value as FunKind)} className="comic-input px-3 py-2 text-sm">
                {FUN_KINDS.filter((f) => f !== 'Image').map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            </div>
            <VoiceTextarea value={content} onChange={setContent} placeholder="Meme caption, joke, or playlist mood..." rows={2} maxLength={MAX_LEN.funContent} />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <VoiceInput value={url} onChange={setUrl} placeholder="URL (https://... optional)" maxLength={MAX_LEN.url} type="url" className="sm:col-span-2" />
              <VoiceInput value={tag} onChange={setTag} placeholder="Tag" maxLength={MAX_LEN.funTag} />
            </div>
            {error && <p className="text-xs font-semibold" style={{ color: 'var(--accent-danger)' }}>{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setFormOpen(false)} className="comic-btn comic-btn-secondary px-4 py-2 text-xs">Cancel</button>
              <button type="submit" className="comic-btn comic-btn-primary px-4 py-2 text-xs">Save Item</button>
            </div>
          </form>
        )}

        {items.length === 0 ? (
          <div className="comic-panel p-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
            {readOnly
              ? 'No memes, playlists, or links shared yet.'
              : 'Stash funny screenshots, study playlists, comic links, and campus memories here anytime.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {items.map((item) => (
              <article key={item.id} className="comic-panel p-4 flex flex-col justify-between gap-3">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
                    <span>{item.kind} · {item.tag}</span>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => void onDeleteItem(item)}
                        aria-label={`Delete ${item.title}`}
                        className="p-1 hover:opacity-75 cursor-pointer"
                        style={{ color: 'var(--accent-danger)' }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <h4 className="font-display text-lg font-bold leading-snug">{item.title}</h4>
                  {item.storageKey && <LocalMemeImage storageKey={item.storageKey} alt={item.title} />}
                  {item.content && <p className="text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>{item.content}</p>}
                </div>
                {item.url && (
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold hover:underline"
                    style={{ color: 'var(--accent-primary)' }}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open Link
                  </a>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
