import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Pause, Play, RotateCcw } from 'lucide-react';
import { sfx } from '../lib/audioFx';

type GamePhase = 'TITLE' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';

/* ==================== GAME 1: BUG-ZAP SNAKE ==================== */

const GRID = 16;
interface Point {
  x: number;
  y: number;
}

function randomFood(snake: Point[]): Point {
  let pt: Point = { x: 8, y: 8 };
  for (let tries = 0; tries < 200; tries++) {
    pt = { x: Math.floor(Math.random() * GRID), y: Math.floor(Math.random() * GRID) };
    if (!snake.some((s) => s.x === pt.x && s.y === pt.y)) break;
  }
  return pt;
}

interface SnakeGameProps {
  bestScore: number;
  onScoreSubmit: (score: number) => void;
  readOnly?: boolean;
}

export function BugZapSnake({ bestScore, onScoreSubmit, readOnly = false }: SnakeGameProps) {
  const [phase, setPhase] = useState<GamePhase>('TITLE');
  const [score, setScore] = useState(0);
  const [snake, setSnake] = useState<Point[]>([
    { x: 6, y: 8 },
    { x: 5, y: 8 },
    { x: 4, y: 8 },
  ]);
  const [food, setFood] = useState<Point>({ x: 11, y: 8 });
  const dirRef = useRef<Point>({ x: 1, y: 0 });
  const scoreRef = useRef(0);

  const startGame = () => {
    const startSnake = [
      { x: 6, y: 8 },
      { x: 5, y: 8 },
      { x: 4, y: 8 },
    ];
    dirRef.current = { x: 1, y: 0 };
    scoreRef.current = 0;
    setScore(0);
    setSnake(startSnake);
    setFood(randomFood(startSnake));
    setPhase('PLAYING');
  };

  const setDirection = useCallback((dx: number, dy: number) => {
    const cur = dirRef.current;
    if (cur.x + dx === 0 && cur.y + dy === 0) return;
    dirRef.current = { x: dx, y: dy };
  }, []);

  useEffect(() => {
    if (phase !== 'PLAYING') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowUp' || e.key === 'w') {
        e.preventDefault();
        setDirection(0, -1);
      } else if (e.key === 'ArrowDown' || e.key === 's') {
        e.preventDefault();
        setDirection(0, 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'a') {
        e.preventDefault();
        setDirection(-1, 0);
      } else if (e.key === 'ArrowRight' || e.key === 'd') {
        e.preventDefault();
        setDirection(1, 0);
      } else if (e.key === ' ') {
        e.preventDefault();
        setPhase('PAUSED');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, setDirection]);

  useEffect(() => {
    if (phase !== 'PLAYING') return;
    const timer = window.setInterval(() => {
      setSnake((prev) => {
        const d = dirRef.current;
        const head = { x: prev[0].x + d.x, y: prev[0].y + d.y };
        const hitWall = head.x < 0 || head.y < 0 || head.x >= GRID || head.y >= GRID;
        const hitSelf = prev.some((s) => s.x === head.x && s.y === head.y);

        if (hitWall || hitSelf) {
          sfx.zap();
          setPhase('GAME_OVER');
          onScoreSubmit(scoreRef.current);
          return prev;
        }

        const next = [head, ...prev];
        if (head.x === food.x && head.y === food.y) {
          sfx.coin();
          scoreRef.current += 1;
          setScore(scoreRef.current);
          setFood(randomFood(next));
          return next;
        }
        next.pop();
        return next;
      });
    }, 135);
    return () => window.clearInterval(timer);
  }, [phase, food, onScoreSubmit]);

  return (
    <div className="comic-panel p-5 flex flex-col sm:flex-row items-center gap-6">
      <div className="relative shrink-0">
        <div
          className="grid border-2 rounded-lg overflow-hidden"
          style={{
            gridTemplateColumns: `repeat(${GRID}, 1fr)`,
            width: 'min(304px, 80vw)',
            height: 'min(304px, 80vw)',
            borderColor: 'var(--ink)',
            backgroundColor: 'var(--bg-recessed)',
          }}
        >
          {Array.from({ length: GRID * GRID }).map((_, idx) => {
            const x = idx % GRID;
            const y = Math.floor(idx / GRID);
            const isHead = snake[0]?.x === x && snake[0]?.y === y;
            const isBody = !isHead && snake.some((s) => s.x === x && s.y === y);
            const isFood = food.x === x && food.y === y;

            return (
              <div
                key={idx}
                style={{
                  border: '0.5px solid rgba(255,255,255,0.03)',
                  backgroundColor: isHead
                    ? 'var(--accent-primary)'
                    : isBody
                      ? 'var(--accent-success)'
                      : isFood
                        ? 'var(--accent-secondary)'
                        : 'transparent',
                  borderRadius: isFood ? '999px' : isHead ? '3px' : '1px',
                }}
              />
            );
          })}
        </div>

        {phase !== 'PLAYING' && (
          <div
            className="absolute inset-0 rounded-lg flex flex-col items-center justify-center p-4 text-center gap-3"
            style={{ backgroundColor: 'rgba(5, 7, 13, 0.82)' }}
          >
            <h3 className="font-display text-2xl font-bold text-white">
              {phase === 'TITLE' ? 'Bug-Zap Snake' : phase === 'PAUSED' ? 'Paused' : `Score: ${score}`}
            </h3>
            <p className="text-xs text-slate-300 max-w-[200px]">
              {phase === 'TITLE'
                ? readOnly
                  ? 'Use arrow keys or D-pad to move.'
                  : 'Arrow keys or D-pad to move. Hit 5+ to clear the daily snake quest.'
                : phase === 'GAME_OVER'
                  ? readOnly
                    ? `Session best: ${Math.max(bestScore, score)}`
                    : `Personal best: ${Math.max(bestScore, score)}`
                  : 'Press Resume to keep playing.'}
            </p>
            <button
              type="button"
              onClick={phase === 'PAUSED' ? () => setPhase('PLAYING') : startGame}
              className="comic-btn comic-btn-primary px-4 py-2 text-xs"
            >
              {phase === 'PAUSED' ? <Play className="w-4 h-4" /> : <RotateCcw className="w-4 h-4" />}
              {phase === 'TITLE' ? 'Start Game' : phase === 'PAUSED' ? 'Resume' : 'Play Again'}
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 w-full space-y-4">
        <div>
          <h3 className="font-display text-2xl font-bold">Bug-Zap Snake</h3>
          <p className="text-sm font-mono tabular-nums mt-1" style={{ color: 'var(--text-muted)' }}>
            Score {score} · {readOnly ? `Session best ${bestScore}` : `Best ${bestScore}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {phase === 'PLAYING' ? (
            <button type="button" onClick={() => setPhase('PAUSED')} className="comic-btn comic-btn-secondary px-3 py-2 text-xs">
              <Pause className="w-3.5 h-3.5" />
              Pause
            </button>
          ) : (
            <button type="button" onClick={startGame} className="comic-btn comic-btn-primary px-3 py-2 text-xs">
              <Play className="w-3.5 h-3.5" />
              {phase === 'TITLE' ? 'Start' : 'Restart'}
            </button>
          )}
        </div>
        {/* Touch D-Pad */}
        <div className="grid grid-cols-3 gap-1.5 w-36 pt-1">
          <div />
          <button type="button" aria-label="Up" onClick={() => setDirection(0, -1)} className="comic-btn comic-btn-secondary h-10 p-0">
            <ArrowUp className="w-4 h-4" />
          </button>
          <div />
          <button type="button" aria-label="Left" onClick={() => setDirection(-1, 0)} className="comic-btn comic-btn-secondary h-10 p-0">
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button type="button" aria-label="Down" onClick={() => setDirection(0, 1)} className="comic-btn comic-btn-secondary h-10 p-0">
            <ArrowDown className="w-4 h-4" />
          </button>
          <button type="button" aria-label="Right" onClick={() => setDirection(1, 0)} className="comic-btn comic-btn-secondary h-10 p-0">
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

/* ==================== GAME 2: SYNTAX MEMORY FLIP ==================== */

const MEMORY_TOKENS = ['O(1)', 'O(log n)', 'DFS', 'BFS', 'FIFO', 'LIFO', 'ACID', 'HTTP'];

interface MemoryCard {
  id: number;
  label: string;
  matched: boolean;
}

function buildDeck(): MemoryCard[] {
  const raw = [...MEMORY_TOKENS, ...MEMORY_TOKENS];
  for (let i = raw.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [raw[i], raw[j]] = [raw[j], raw[i]];
  }
  return raw.map((label, id) => ({ id, label, matched: false }));
}

interface MemoryFlipProps {
  bestMoves: number;
  onComplete: (moves: number) => void;
  readOnly?: boolean;
}

export function SyntaxMemoryFlip({ bestMoves, onComplete, readOnly = false }: MemoryFlipProps) {
  const [deck, setDeck] = useState<MemoryCard[]>(() => buildDeck());
  const [flippedIds, setFlippedIds] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [won, setWon] = useState(false);
  const lockRef = useRef(false);

  const reset = () => {
    lockRef.current = false;
    setDeck(buildDeck());
    setFlippedIds([]);
    setMoves(0);
    setWon(false);
  };

  const handlePick = (card: MemoryCard) => {
    if (lockRef.current || card.matched || flippedIds.includes(card.id) || won) return;
    sfx.flip();
    const nextFlipped = [...flippedIds, card.id];
    setFlippedIds(nextFlipped);

    if (nextFlipped.length === 2) {
      const nextMoves = moves + 1;
      setMoves(nextMoves);
      const first = deck.find((c) => c.id === nextFlipped[0]);
      const second = card;

      if (first && first.label === second.label) {
        sfx.match();
        const updated = deck.map((c) =>
          c.id === first.id || c.id === second.id ? { ...c, matched: true } : c
        );
        setDeck(updated);
        setFlippedIds([]);
        if (updated.every((c) => c.matched)) {
          setWon(true);
          sfx.levelUp();
          onComplete(nextMoves);
        }
      } else {
        lockRef.current = true;
        window.setTimeout(() => {
          setFlippedIds([]);
          lockRef.current = false;
        }, 650);
      }
    }
  };

  return (
    <div className="comic-panel p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-2xl font-bold">Syntax Memory Flip</h3>
          <p className="text-sm font-mono tabular-nums mt-0.5" style={{ color: 'var(--text-muted)' }}>
            Moves {moves} · {readOnly ? `Session best ${bestMoves > 0 ? bestMoves : '—'}` : `Best ${bestMoves > 0 ? bestMoves : '—'}`}
          </p>
        </div>
        <button type="button" onClick={reset} className="comic-btn comic-btn-secondary px-3 py-2 text-xs">
          <RotateCcw className="w-3.5 h-3.5" />
          New Shuffle
        </button>
      </div>

      <div className="grid grid-cols-4 gap-2.5 max-w-md">
        {deck.map((card) => {
          const revealed = card.matched || flippedIds.includes(card.id);
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => handlePick(card)}
              className="h-16 sm:h-[72px] rounded-lg border-2 font-mono text-xs sm:text-sm font-semibold transition-transform active:scale-95 cursor-pointer"
              style={{
                borderColor: 'var(--ink)',
                boxShadow: revealed ? '1px 1px 0 0 var(--shadow-color)' : '3px 3px 0 0 var(--shadow-color)',
                backgroundColor: card.matched
                  ? 'var(--accent-success)'
                  : revealed
                    ? 'var(--accent-primary)'
                    : 'var(--bg-surface)',
                color: revealed ? 'var(--text-on-accent)' : 'var(--text-muted)',
              }}
            >
              {revealed ? card.label : '?'}
            </button>
          );
        })}
      </div>

      {won && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-sm font-semibold" style={{ color: 'var(--accent-success)' }}>
          <span>Cleared in {moves} moves!</span>
          <button type="button" onClick={reset} className="comic-btn comic-btn-primary px-3 py-1.5 text-xs">
            Play Again
          </button>
        </div>
      )}
    </div>
  );
}
