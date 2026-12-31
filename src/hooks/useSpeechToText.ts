import { useCallback, useEffect, useState } from 'react';

interface SpeechRecognitionAlternative {
  transcript: string;
}

interface SpeechRecognitionResult {
  isFinal: boolean;
  0: SpeechRecognitionAlternative;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResult>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Singleton coordinator so only one microphone input listens at a time */
let activeSession: { id: string; instance: SpeechRecognitionInstance; cancel: () => void } | null = null;

export function stopAnyActiveDictation(): void {
  if (activeSession) {
    const s = activeSession;
    activeSession = null;
    try {
      s.instance.stop();
    } catch {
      // ignore if already ended
    }
    s.cancel();
  }
}

export function useSpeechToText(
  fieldId: string,
  onFinalText: (text: string) => void
) {
  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const supported = getSpeechCtor() !== null;

  const stop = useCallback(() => {
    if (activeSession && activeSession.id === fieldId) {
      const s = activeSession;
      activeSession = null;
      try {
        s.instance.stop();
      } catch {
        // ignore stop errors
      }
    }
    setIsListening(false);
    setInterimText('');
  }, [fieldId]);

  const start = useCallback(() => {
    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setErrorMsg('Voice dictation needs Chrome, Edge, or Safari.');
      return;
    }

    stopAnyActiveDictation();
    setErrorMsg(null);
    setInterimText('');

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';

    rec.onresult = (event) => {
      let interim = '';
      let finalChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res[0]?.transcript ?? '';
        if (res.isFinal) {
          finalChunk += transcript;
        } else {
          interim += transcript;
        }
      }
      if (finalChunk.trim()) {
        onFinalText(finalChunk.trim());
      }
      setInterimText(interim.trim());
    };

    rec.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setErrorMsg('Mic permission blocked. Allow mic in browser settings.');
      } else if (event.error === 'no-speech') {
        setErrorMsg('No speech detected. Try speaking closer to the mic.');
      } else if (event.error !== 'aborted') {
        setErrorMsg('Voice dictation paused. Try again.');
      }
      setIsListening(false);
      setInterimText('');
      if (activeSession?.id === fieldId) activeSession = null;
    };

    rec.onend = () => {
      setIsListening(false);
      setInterimText('');
      if (activeSession?.id === fieldId) activeSession = null;
    };

    activeSession = {
      id: fieldId,
      instance: rec,
      cancel: () => {
        setIsListening(false);
        setInterimText('');
      },
    };

    try {
      rec.start();
      setIsListening(true);
    } catch {
      activeSession = null;
      setIsListening(false);
      setErrorMsg('Could not start microphone.');
    }
  }, [fieldId, onFinalText]);

  const toggle = useCallback(() => {
    if (isListening) stop();
    else start();
  }, [isListening, start, stop]);

  useEffect(() => {
    return () => {
      if (activeSession && activeSession.id === fieldId) {
        try {
          activeSession.instance.abort();
        } catch {
          // ignore cleanup abort
        }
        activeSession = null;
      }
    };
  }, [fieldId]);

  return {
    supported,
    isListening,
    interimText,
    errorMsg,
    toggle,
    stop,
    clearError: () => setErrorMsg(null),
  };
}
