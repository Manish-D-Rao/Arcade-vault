import { useId } from 'react';
import { Mic, MicOff } from 'lucide-react';
import { useSpeechToText } from '../hooks/useSpeechToText';

interface VoiceInputProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  maxLength?: number;
  className?: string;
  inputClassName?: string;
  type?: 'text' | 'url';
  ariaLabel?: string;
  autoFocus?: boolean;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  replaceOnDictate?: boolean;
  listId?: string;
}

export function VoiceInput({
  value,
  onChange,
  placeholder,
  maxLength = 300,
  className = '',
  inputClassName = '',
  type = 'text',
  ariaLabel,
  autoFocus,
  onKeyDown,
  replaceOnDictate = false,
  listId,
}: VoiceInputProps) {
  const fieldId = useId();
  const { isListening, interimText, errorMsg, toggle, supported } = useSpeechToText(
    fieldId,
    (spoken) => {
      const merged = replaceOnDictate ? spoken : value ? `${value.trimEnd()} ${spoken}` : spoken;
      onChange(merged.slice(0, maxLength));
    }
  );

  return (
    <div className={`w-full ${className}`}>
      <div className="relative flex items-center">
        <input
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value.slice(0, maxLength))}
          placeholder={isListening ? (interimText || 'Listening... speak now') : placeholder}
          maxLength={maxLength}
          aria-label={ariaLabel || placeholder}
          autoFocus={autoFocus}
          onKeyDown={onKeyDown}
          list={listId}
          className={`comic-input w-full pl-3.5 pr-11 py-2.5 text-sm ${inputClassName}`}
        />
        <button
          type="button"
          onClick={toggle}
          title={isListening ? 'Stop voice dictation' : supported ? 'Dictate with microphone' : 'Voice dictation requires Chrome, Edge, or Safari'}
          aria-label={isListening ? 'Stop voice dictation' : 'Start voice dictation'}
          className="absolute right-1.5 w-8 h-8 rounded-md flex items-center justify-center transition-colors cursor-pointer"
          style={{
            backgroundColor: isListening ? 'var(--accent-danger)' : 'transparent',
            color: isListening ? '#111827' : 'var(--text-muted)',
          }}
        >
          {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>
      </div>
      {(isListening || errorMsg) && (
        <p
          className="mt-1 text-xs"
          style={{ color: errorMsg ? 'var(--accent-danger)' : 'var(--accent-primary)' }}
        >
          {errorMsg ? errorMsg : interimText ? `Listening: "${interimText}"` : 'Listening... click mic to stop'}
        </p>
      )}
    </div>
  );
}

interface VoiceTextareaProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  maxLength?: number;
  rows?: number;
  className?: string;
  textareaClassName?: string;
  ariaLabel?: string;
}

export function VoiceTextarea({
  value,
  onChange,
  placeholder,
  maxLength = 5000,
  rows = 4,
  className = '',
  textareaClassName = '',
  ariaLabel,
}: VoiceTextareaProps) {
  const fieldId = useId();
  const { isListening, interimText, errorMsg, toggle, supported } = useSpeechToText(
    fieldId,
    (spoken) => {
      const merged = value ? `${value.trimEnd()}${value.endsWith('\n') ? '' : ' '}${spoken}` : spoken;
      onChange(merged.slice(0, maxLength));
    }
  );

  return (
    <div className={`w-full ${className}`}>
      <div className="relative">
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value.slice(0, maxLength))}
          placeholder={isListening ? (interimText || 'Listening... speak now') : placeholder}
          maxLength={maxLength}
          rows={rows}
          aria-label={ariaLabel || placeholder}
          className={`comic-input w-full pl-3.5 pr-12 py-2.5 text-sm leading-relaxed resize-y ${textareaClassName}`}
        />
        <button
          type="button"
          onClick={toggle}
          title={isListening ? 'Stop voice dictation' : supported ? 'Dictate with microphone' : 'Voice dictation requires Chrome, Edge, or Safari'}
          aria-label={isListening ? 'Stop voice dictation' : 'Start voice dictation'}
          className="absolute right-2 top-2 w-8 h-8 rounded-md flex items-center justify-center transition-colors cursor-pointer"
          style={{
            backgroundColor: isListening ? 'var(--accent-danger)' : 'var(--bg-surface)',
            color: isListening ? '#111827' : 'var(--text-main)',
            border: '1.5px solid var(--ink)',
          }}
        >
          {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>
      </div>
      <div className="mt-1 flex items-center justify-between gap-2 text-xs">
        <span style={{ color: errorMsg ? 'var(--accent-danger)' : isListening ? 'var(--accent-primary)' : 'var(--text-muted)' }}>
          {errorMsg
            ? errorMsg
            : isListening
              ? interimText
                ? `Listening: "${interimText}"`
                : 'Listening... click mic to stop'
              : ''}
        </span>
        <span className="font-mono tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>
          {value.length}/{maxLength}
        </span>
      </div>
    </div>
  );
}
