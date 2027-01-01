import { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Hash,
  RotateCcw,
  Save,
  Wand2,
  WrapText,
} from 'lucide-react';
import { formatCodeSnippet } from '../lib/codeFormatter';
import { MAX_LEN, type LabLanguage } from '../types';

export interface CodeSelectionInfo {
  text: string;
  startLine: number;
  endLine: number;
}

interface BuiltInCodeEditorProps {
  value: string;
  language: LabLanguage;
  onChange: (next: string) => void;
  onSave?: () => void;
  saving?: boolean;
  isDirty?: boolean;
  onSelectionChange?: (selection: CodeSelectionInfo | null) => void;
  onToast?: (msg: string) => void;
  minHeightClass?: string;
  placeholder?: string;
  readOnly?: boolean;
}

const AUTO_PAIRS: Record<string, string> = {
  '(': ')',
  '[': ']',
  '{': '}',
  '"': '"',
  "'": "'",
  '`': '`',
};

const CLOSING_CHARS = new Set([')', ']', '}', '"', "'", '`']);

function getCommentPrefix(language: LabLanguage): string {
  const lower = language.toLowerCase();
  if (lower.includes('python')) return '# ';
  if (lower.includes('sql')) return '-- ';
  return '// ';
}

function getLineCol(text: string, offset: number): { line: number; col: number } {
  const before = text.slice(0, Math.max(0, offset));
  const lines = before.split('\n');
  return {
    line: lines.length,
    col: lines[lines.length - 1].length + 1,
  };
}

export function BuiltInCodeEditor({
  value,
  language,
  onChange,
  onSave,
  saving = false,
  isDirty = false,
  onSelectionChange,
  onToast,
  minHeightClass = 'min-h-[300px]',
  placeholder = '// Write or paste your lab program here...',
  readOnly = false,
}: BuiltInCodeEditorProps) {
  const [showLineNumbers, setShowLineNumbers] = useState(true);
  const [wordWrap, setWordWrap] = useState(false);
  const [fontSize, setFontSize] = useState<'xs' | 'sm' | 'base'>('xs');
  const [undoCode, setUndoCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [cursor, setCursor] = useState<{ line: number; col: number }>({ line: 1, col: 1 });

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);

  const lineCount = useMemo(() => Math.max(1, value.split('\n').length), [value]);

  const syncCursorAndSelection = (el: HTMLTextAreaElement) => {
    setCursor(getLineCol(el.value, el.selectionStart ?? 0));
    if (!onSelectionChange) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (end > start) {
      const selectedText = el.value.slice(start, end);
      if (selectedText.trim().length > 0) {
        const startLine = getLineCol(el.value, start).line;
        const endLine = getLineCol(el.value, end).line;
        onSelectionChange({ text: selectedText, startLine, endLine });
        return;
      }
    }
    onSelectionChange(null);
  };

  const handleScroll = () => {
    if (textareaRef.current && gutterRef.current) {
      gutterRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  const applyEdit = (next: string, nextStart: number, nextEnd: number) => {
    const clamped = next.slice(0, MAX_LEN.code);
    onChange(clamped);
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(nextStart, nextEnd);
      syncCursorAndSelection(el);
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (readOnly) return;
    const el = e.currentTarget;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;

    // Save shortcut: Ctrl+S / Cmd+S
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      if (onSave) {
        e.preventDefault();
        onSave();
      }
      return;
    }

    // Toggle line comment: Ctrl+/ or Cmd+/
    if ((e.ctrlKey || e.metaKey) && e.key === '/') {
      e.preventDefault();
      const prefix = getCommentPrefix(language);
      const barePrefix = prefix.trim();
      const blockStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
      const lineEndIdx = value.indexOf('\n', end);
      const blockEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
      const lines = value.slice(blockStart, blockEnd).split('\n');

      const allCommented = lines.every((l) => {
        const trimmed = l.trimStart();
        return trimmed === '' || trimmed.startsWith(barePrefix);
      });

      let deltaFirst = 0;
      let deltaTotal = 0;
      const updated = lines.map((line, idx) => {
        if (line.trim() === '') return line;
        const leadingLen = line.length - line.trimStart().length;
        const leading = line.slice(0, leadingLen);
        const rest = line.slice(leadingLen);
        if (allCommented) {
          const removeLen = rest.startsWith(prefix) ? prefix.length : rest.startsWith(barePrefix) ? barePrefix.length : 0;
          if (idx === 0) deltaFirst = -removeLen;
          deltaTotal -= removeLen;
          return leading + rest.slice(removeLen);
        }
        if (idx === 0) deltaFirst = prefix.length;
        deltaTotal += prefix.length;
        return leading + prefix + rest;
      });

      const next = value.slice(0, blockStart) + updated.join('\n') + value.slice(blockEnd);
      applyEdit(
        next,
        Math.max(blockStart, start + deltaFirst),
        Math.max(blockStart, end + deltaTotal)
      );
      return;
    }

    // Move current line up/down: Alt + ArrowUp / ArrowDown
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
      const lineEndIdx = value.indexOf('\n', end);
      const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx;

      if (e.key === 'ArrowUp' && lineStart > 0) {
        e.preventDefault();
        const prevStart = value.lastIndexOf('\n', Math.max(0, lineStart - 2)) + 1;
        const prevLine = value.slice(prevStart, lineStart - 1);
        const currBlock = value.slice(lineStart, lineEnd);
        const next = value.slice(0, prevStart) + currBlock + '\n' + prevLine + value.slice(lineEnd);
        const shift = prevLine.length + 1;
        applyEdit(next, start - shift, end - shift);
        return;
      }

      if (e.key === 'ArrowDown' && lineEnd < value.length) {
        e.preventDefault();
        const nextLineEndIdx = value.indexOf('\n', lineEnd + 1);
        const nextLineEnd = nextLineEndIdx === -1 ? value.length : nextLineEndIdx;
        const nextLine = value.slice(lineEnd + 1, nextLineEnd);
        const currBlock = value.slice(lineStart, lineEnd);
        const next = value.slice(0, lineStart) + nextLine + '\n' + currBlock + value.slice(nextLineEnd);
        const shift = nextLine.length + 1;
        applyEdit(next, start + shift, end + shift);
        return;
      }
    }

    // Paired Backspace: delete both characters when inside an empty pair like (), [], {}, "", '', ``
    if (e.key === 'Backspace' && start === end && start > 0 && start < value.length) {
      const prevChar = value[start - 1];
      const nextChar = value[start];
      if (AUTO_PAIRS[prevChar] === nextChar) {
        e.preventDefault();
        const next = value.slice(0, start - 1) + value.slice(start + 1);
        applyEdit(next, start - 1, start - 1);
        return;
      }
    }

    // Tab / Shift+Tab smart indentation
    if (e.key === 'Tab') {
      e.preventDefault();
      const indent = '  ';
      if (start === end && !e.shiftKey) {
        const next = value.slice(0, start) + indent + value.slice(end);
        applyEdit(next, start + indent.length, start + indent.length);
        return;
      }

      const blockStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
      const lineEndIdx = value.indexOf('\n', end);
      const blockEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
      const block = value.slice(blockStart, blockEnd);
      const lines = block.split('\n');

      let deltaFirst = 0;
      let deltaTotal = 0;
      const updatedLines = lines.map((line, idx) => {
        if (e.shiftKey) {
          if (line.startsWith(indent)) {
            if (idx === 0) deltaFirst = -indent.length;
            deltaTotal -= indent.length;
            return line.slice(indent.length);
          }
          if (line.startsWith('\t')) {
            if (idx === 0) deltaFirst = -1;
            deltaTotal -= 1;
            return line.slice(1);
          }
          return line;
        }
        if (idx === 0) deltaFirst = indent.length;
        deltaTotal += indent.length;
        return indent + line;
      });

      const next = value.slice(0, blockStart) + updatedLines.join('\n') + value.slice(blockEnd);
      applyEdit(
        next,
        Math.max(blockStart, start + deltaFirst),
        Math.max(blockStart, end + deltaTotal)
      );
      return;
    }

    // Enter: expand empty bracket pairs ({|}, [|], (|)) cleanly & preserve indentation
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
      const currentLine = value.slice(lineStart, start);
      const leadingMatch = currentLine.match(/^[ \t]*/);
      const leading = leadingMatch ? leadingMatch[0] : '';
      const prevChar = start > 0 ? value[start - 1] : '';
      const nextChar = start < value.length ? value[start] : '';

      if (start === end && ((prevChar === '{' && nextChar === '}') || (prevChar === '[' && nextChar === ']') || (prevChar === '(' && nextChar === ')'))) {
        e.preventDefault();
        const middle = `\n${leading}  `;
        const closingLine = `\n${leading}`;
        const next = value.slice(0, start) + middle + closingLine + value.slice(end);
        const caret = start + middle.length;
        applyEdit(next, caret, caret);
        return;
      }

      const trimmedEnd = currentLine.trimEnd();
      const extraIndent =
        trimmedEnd.endsWith('{') || trimmedEnd.endsWith(':') || trimmedEnd.endsWith('(')
          ? '  '
          : '';
      const insertion = `\n${leading}${extraIndent}`;
      e.preventDefault();
      const next = value.slice(0, start) + insertion + value.slice(end);
      const caret = start + insertion.length;
      applyEdit(next, caret, caret);
      return;
    }

    // Auto-close brackets & quotes, wrap selected text, and skip-over closing chars
    if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) {
      const prevChar = start > 0 ? value[start - 1] : '';
      const nextChar = start < value.length ? value[start] : '';
      const isEscaped = prevChar === '\\';
      const closingForKey = AUTO_PAIRS[e.key];
      const isQuote = e.key === '"' || e.key === "'" || e.key === '`';

      // Wrap selected text with matching pair: hello -> "hello" or (hello)
      if (start !== end && closingForKey) {
        e.preventDefault();
        const selected = value.slice(start, end);
        const next = value.slice(0, start) + e.key + selected + closingForKey + value.slice(end);
        applyEdit(next, start + 1, end + 1);
        return;
      }

      // Skip over closing bracket / quote if cursor is already right before it
      if (start === end && !isEscaped && CLOSING_CHARS.has(e.key) && nextChar === e.key) {
        e.preventDefault();
        window.requestAnimationFrame(() => {
          const target = textareaRef.current;
          if (!target) return;
          target.setSelectionRange(start + 1, start + 1);
          syncCursorAndSelection(target);
        });
        return;
      }

      // Insert paired opening + closing character and place cursor in the middle
      if (start === end && closingForKey && !isEscaped) {
        // Avoid auto-closing apostrophe inside a word (e.g. don't)
        if (e.key === "'" && /[A-Za-z0-9]/.test(prevChar)) {
          return;
        }
        // Avoid auto-closing a quote immediately before a word character
        if (isQuote && /[A-Za-z0-9]/.test(nextChar)) {
          return;
        }
        e.preventDefault();
        const next = value.slice(0, start) + e.key + closingForKey + value.slice(end);
        applyEdit(next, start + 1, start + 1);
      }
    }
  };

  const handleFormat = () => {
    if (!value.trim()) return;
    setUndoCode(value);
    onChange(formatCodeSnippet(value, language, 2));
    onToast?.(`Formatted ${language} code`);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      onToast?.('Code copied to clipboard');
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      onToast?.('Could not access clipboard');
    }
  };

  const fontClass =
    fontSize === 'base'
      ? 'text-sm sm:text-[15px] leading-7'
      : fontSize === 'sm'
        ? 'text-[13px] leading-6'
        : 'text-xs leading-6';

  return (
    <div className="rounded-xl border-2 overflow-hidden" style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-recessed)' }}>
      {/* Editor Toolbar */}
      <div
        className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 border-b-2"
        style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-surface)' }}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className="px-2 py-0.5 rounded border text-[11px] font-mono font-bold"
            style={{ borderColor: 'var(--ink)', backgroundColor: 'var(--bg-panel)', color: 'var(--accent-primary)' }}
          >
            {language}
          </span>
          <button
            type="button"
            onClick={() => setShowLineNumbers((v) => !v)}
            title="Toggle line numbers"
            aria-label="Toggle line numbers"
            className="comic-btn comic-btn-secondary px-2 py-1 text-[11px]"
          >
            <Hash className="w-3 h-3" />
            <span className="hidden sm:inline">{showLineNumbers ? 'Lines' : 'No lines'}</span>
          </button>
          <button
            type="button"
            onClick={() => setWordWrap((v) => !v)}
            title="Toggle word wrap"
            aria-label="Toggle word wrap"
            className={`comic-btn px-2 py-1 text-[11px] ${wordWrap ? 'comic-btn-primary' : 'comic-btn-secondary'}`}
          >
            <WrapText className="w-3 h-3" />
            <span className="hidden sm:inline">Wrap</span>
          </button>
          <button
            type="button"
            onClick={() => setFontSize((s) => (s === 'xs' ? 'sm' : s === 'sm' ? 'base' : 'xs'))}
            title="Cycle editor text size"
            aria-label="Cycle editor text size"
            className="comic-btn comic-btn-secondary px-2 py-1 text-[11px] font-mono"
          >
            {fontSize === 'xs' ? 'A' : fontSize === 'sm' ? 'A+' : 'A++'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!readOnly && undoCode !== null && (
            <button
              type="button"
              onClick={() => {
                onChange(undoCode);
                setUndoCode(null);
              }}
              className="comic-btn comic-btn-secondary px-2 py-1 text-[11px]"
            >
              <RotateCcw className="w-3 h-3" />
              Undo
            </button>
          )}
          {!readOnly && (
            <button
              type="button"
              onClick={handleFormat}
              className="comic-btn comic-btn-secondary px-2.5 py-1 text-[11px]"
            >
              <Wand2 className="w-3 h-3" />
              Format
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="comic-btn comic-btn-secondary px-2.5 py-1 text-[11px]"
          >
            {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          {!readOnly && onSave && (
            <button
              type="button"
              disabled={saving || !isDirty}
              onClick={onSave}
              className={`comic-btn px-2.5 py-1 text-[11px] ${isDirty ? 'comic-btn-primary' : 'comic-btn-secondary'}`}
            >
              <Save className="w-3 h-3" />
              {saving ? 'Saving...' : isDirty ? 'Save' : 'Saved'}
            </button>
          )}
        </div>
      </div>

      {/* Synced Line-Number Gutter + Editable Textarea */}
      <div className="relative flex w-full" style={{ backgroundColor: 'var(--bg-recessed)' }}>
        {showLineNumbers && (
          <div
            ref={gutterRef}
            aria-hidden="true"
            className={`py-3.5 px-2.5 select-none overflow-hidden text-right font-mono tabular-nums border-r shrink-0 ${fontClass}`}
            style={{
              borderColor: 'var(--border-color)',
              backgroundColor: 'var(--bg-panel)',
              color: 'var(--text-muted)',
              minWidth: lineCount >= 100 ? '3rem' : '2.4rem',
              maxHeight: '520px',
            }}
          >
            {Array.from({ length: lineCount }, (_, idx) => (
              <div key={idx}>{idx + 1}</div>
            ))}
          </div>
        )}
        <textarea
          ref={textareaRef}
          value={value}
          readOnly={readOnly}
          onChange={(e) => {
            if (readOnly) return;
            onChange(e.target.value.slice(0, MAX_LEN.code));
            syncCursorAndSelection(e.currentTarget);
          }}
          onKeyDown={handleKeyDown}
          onScroll={handleScroll}
          onClick={(e) => syncCursorAndSelection(e.currentTarget)}
          onKeyUp={(e) => syncCursorAndSelection(e.currentTarget)}
          onSelect={(e) => syncCursorAndSelection(e.currentTarget)}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          wrap={wordWrap ? 'soft' : 'off'}
          placeholder={placeholder}
          aria-label={`${language} code editor`}
          className={`flex-1 w-full p-3.5 font-mono bg-transparent outline-none resize-y ${fontClass} ${minHeightClass}`}
          style={{
            color: 'var(--text-main)',
            tabSize: 2,
            maxHeight: '520px',
            overflowX: wordWrap ? 'hidden' : 'auto',
          }}
        />
      </div>

      {/* Status Footer */}
      <div
        className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 border-t text-[11px] font-mono tabular-nums"
        style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-panel)', color: 'var(--text-muted)' }}
      >
        <span>
          Ln {cursor.line}, Col {cursor.col} · {lineCount} line{lineCount === 1 ? '' : 's'}
        </span>
        <span className="hidden sm:inline">
          {readOnly
            ? 'Read-only code view'
            : `Auto-pairs · Tab indent · Ctrl+/ comment · Alt+↑↓ move${onSave ? ' · Ctrl+S save' : ''}`}
        </span>
      </div>
    </div>
  );
}
