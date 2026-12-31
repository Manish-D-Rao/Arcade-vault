import { useCallback, useEffect, useRef, useState } from 'react';

export function useReadAloud() {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [rate, setRate] = useState<number>(1);
  const chunksRef = useRef<string[]>([]);
  const cancelledRef = useRef(false);

  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  const stop = useCallback(() => {
    cancelledRef.current = true;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    setIsPaused(false);
    setActiveIndex(-1);
  }, []);

  const speakAt = useCallback(
    (index: number, speechRate: number) => {
      if (!supported) return;
      const chunks = chunksRef.current;
      if (index < 0 || index >= chunks.length) {
        stop();
        return;
      }
      cancelledRef.current = false;
      setActiveIndex(index);
      setIsSpeaking(true);
      setIsPaused(false);

      const utter = new SpeechSynthesisUtterance(chunks[index]);
      utter.rate = speechRate;
      utter.onend = () => {
        if (!cancelledRef.current) {
          speakAt(index + 1, speechRate);
        }
      };
      utter.onerror = () => {
        if (!cancelledRef.current) {
          stop();
        }
      };
      window.speechSynthesis.speak(utter);
    },
    [supported, stop]
  );

  const play = useCallback(
    (chunks: string[], startIndex = 0) => {
      if (!supported || chunks.length === 0) return;
      window.speechSynthesis.cancel();
      chunksRef.current = chunks;
      speakAt(startIndex, rate);
    },
    [supported, speakAt, rate]
  );

  const togglePause = useCallback(() => {
    if (!supported || !isSpeaking) return;
    if (isPaused) {
      window.speechSynthesis.resume();
      setIsPaused(false);
    } else {
      window.speechSynthesis.pause();
      setIsPaused(true);
    }
  }, [supported, isSpeaking, isPaused]);

  const cycleRate = useCallback(() => {
    const next = rate === 1 ? 1.25 : rate === 1.25 ? 1.5 : 1;
    setRate(next);
    if (isSpeaking && activeIndex >= 0) {
      window.speechSynthesis.cancel();
      cancelledRef.current = true;
      setTimeout(() => speakAt(activeIndex, next), 40);
    }
  }, [rate, isSpeaking, activeIndex, speakAt]);

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  return {
    supported,
    isSpeaking,
    isPaused,
    activeIndex,
    rate,
    play,
    togglePause,
    stop,
    cycleRate,
  };
}
