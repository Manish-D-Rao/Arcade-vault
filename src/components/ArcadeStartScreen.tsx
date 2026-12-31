import { useEffect, useState } from 'react';
import { Gamepad2, Play, Trophy } from 'lucide-react';
import { SEM6_META } from '../data/sem6Data';
import { sfx } from '../lib/audioFx';
import HERO_ART_URL from '../assets/images/arcade_hero_splash_1798729704762.jpg';
import AVATAR_ART_URL from '../assets/images/arcade_avatar_emblem_1798729705871.jpg';

interface ArcadeStartScreenProps {
  playerName: string;
  level: number;
  xp: number;
  streak: number;
  onStartEntering: () => void;
  onEntered: () => void;
}

export function ArcadeStartScreen({
  playerName,
  level,
  xp,
  streak,
  onStartEntering,
  onEntered,
}: ArcadeStartScreenProps) {
  const [phase, setPhase] = useState<'idle' | 'entering'>('idle');
  const [heroFailed, setHeroFailed] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const handleEnter = () => {
    if (phase === 'entering') return;
    sfx.levelUp();

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      onStartEntering();
      onEntered();
      return;
    }

    setPhase('entering');
    onStartEntering();
    window.setTimeout(() => {
      onEntered();
    }, 820);
  };

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    const prevHtmlOverscroll = html.style.overscrollBehavior;
    const prevBodyOverscroll = body.style.overscrollBehavior;

    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.overscrollBehavior = 'none';
    window.scrollTo(0, 0);

    return () => {
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
      html.style.overscrollBehavior = prevHtmlOverscroll;
      body.style.overscrollBehavior = prevBodyOverscroll;
    };
  }, []);

  useEffect(() => {
    if (phase !== 'idle') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
        e.preventDefault();
        handleEnter();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const isEntering = phase === 'entering';

  return (
    <div
      className={`fixed inset-0 z-[70] flex items-center justify-center p-5 sm:p-8 overflow-hidden touch-none ${
        isEntering ? 'pointer-events-none' : ''
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="Start ArcadeVault"
    >
      {/* Top & Bottom Comic Shutter Doors */}
      <div
        className={`fixed inset-x-0 top-0 h-1/2 arcade-shutter-top ${isEntering ? 'is-open' : ''}`}
        style={{
          backgroundColor: 'var(--bg-canvas)',
          backgroundImage: 'radial-gradient(var(--dot-color) 1.5px, transparent 1.5px)',
          backgroundSize: '18px 18px',
          borderBottom: isEntering ? '3px solid var(--accent-primary)' : '0px solid transparent',
        }}
        aria-hidden="true"
      />
      <div
        className={`fixed inset-x-0 bottom-0 h-1/2 arcade-shutter-bottom ${isEntering ? 'is-open' : ''}`}
        style={{
          backgroundColor: 'var(--bg-canvas)',
          backgroundImage: 'radial-gradient(var(--dot-color) 1.5px, transparent 1.5px)',
          backgroundSize: '18px 18px',
          borderTop: isEntering ? '3px solid var(--accent-secondary)' : '0px solid transparent',
        }}
        aria-hidden="true"
      />

      {/* Crisp Flash Burst on Launch */}
      {isEntering && (
        <div
          className="fixed inset-0 z-20 flex items-center justify-center pointer-events-none"
          aria-hidden="true"
        >
          <div className="arcade-flash-ring" />
          <div
            className="arcade-start-burst font-display text-4xl sm:text-6xl font-bold px-8 py-4 rounded-2xl border-4 tracking-wide"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--text-on-accent)',
              borderColor: 'var(--ink)',
              boxShadow: '8px 8px 0 0 var(--shadow-color)',
            }}
          >
            START!
          </div>
        </div>
      )}

      {/* Main Arcade Start Cabinet Card */}
      <div
        className={`relative z-10 max-w-4xl w-full comic-panel overflow-hidden grid grid-cols-1 md:grid-cols-12 ${
          isEntering ? 'arcade-card-exit' : 'arcade-card-enter'
        }`}
      >
        {/* Left Artwork Panel */}
        <div
          className="md:col-span-6 relative min-h-[220px] md:min-h-[380px] border-b-2 md:border-b-0 md:border-r-2 overflow-hidden"
          style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-recessed)' }}
        >
          {!heroFailed ? (
            <img
              src={HERO_ART_URL}
              alt="Retro comic arcade study desk artwork"
              referrerPolicy="no-referrer"
              onError={() => setHeroFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center p-10">
              <Gamepad2 className="w-20 h-20" style={{ color: 'var(--accent-primary)' }} />
            </div>
          )}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: 'linear-gradient(to top, rgba(9, 12, 22, 0.72), transparent 55%)',
            }}
          />
          <div className="absolute bottom-4 left-4 right-4 flex items-center gap-3 text-white">
            <div
              className="w-11 h-11 rounded-lg border-2 overflow-hidden shrink-0 arcade-float-bob"
              style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-surface)' }}
            >
              {!avatarFailed ? (
                <img
                  src={AVATAR_ART_URL}
                  alt="Player emblem"
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Gamepad2 className="w-6 h-6 m-2" style={{ color: 'var(--accent-primary)' }} />
              )}
            </div>
            <div className="min-w-0">
              <p className="font-display text-lg font-bold leading-tight truncate">{playerName}</p>
              <p className="text-xs font-mono tabular-nums text-slate-200">
                Lv {level} · {xp} XP
              </p>
            </div>
          </div>
        </div>

        {/* Right Start Controls */}
        <div
          className="md:col-span-6 p-7 sm:p-9 flex flex-col justify-between gap-7"
          style={{ backgroundColor: 'var(--bg-panel)' }}
        >
          <div className="space-y-4">
            <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              {SEM6_META.title} · Batch {SEM6_META.defaultBatch}
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-bold leading-[1.02] text-balance">
              ArcadeVault
            </h1>
            <p className="text-sm sm:text-[15px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              Your Semester 6 desk is loaded—timetable, lab code, flashcards, interview prep, papers, and quick breaks are ready inside.
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs font-mono tabular-nums" style={{ color: 'var(--text-main)' }}>
              <span className="inline-flex items-center gap-1.5">
                <Trophy className="w-4 h-4" style={{ color: 'var(--accent-warn)' }} />
                Level {level}
              </span>
              <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
              <span>{xp} XP</span>
              {streak > 0 && (
                <>
                  <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span>
                  <span>{streak} day streak</span>
                </>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <button
              type="button"
              onClick={handleEnter}
              autoFocus
              className="comic-btn comic-btn-primary w-full py-4 px-6 text-base sm:text-lg font-display tracking-wide"
            >
              <Play className="w-5 h-5 fill-current" />
              Start
            </button>
            <p className="text-xs text-center" style={{ color: 'var(--text-muted)' }}>
              Press Enter or Space to start
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
