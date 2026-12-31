import type { LabLanguage } from '../types';

/** Deterministic client-side code formatter supporting C/C++/Java/JS/Python/SQL/HTML */
export function formatCodeSnippet(raw: string, language: LabLanguage, indentSize = 2): string {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\t/g, ' '.repeat(indentSize));
  const lines = normalized.split('\n');
  const unit = ' '.repeat(indentSize);

  if (language === 'Python') {
    const out: string[] = [];
    let blankRun = 0;
    for (const line of lines) {
      const trimmedEnd = line.replace(/\s+$/g, '');
      if (trimmedEnd.trim() === '') {
        blankRun++;
        if (blankRun <= 2) out.push('');
        continue;
      }
      blankRun = 0;
      const leading = trimmedEnd.match(/^ */)?.[0].length ?? 0;
      const normalizedSpaces = Math.round(leading / indentSize) * indentSize;
      out.push(' '.repeat(normalizedSpaces) + trimmedEnd.trimStart());
    }
    return out.join('\n').trim() + '\n';
  }

  if (language === 'SQL') {
    const keywords = [
      'SELECT', 'FROM', 'WHERE', 'GROUP BY', 'HAVING', 'ORDER BY',
      'INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'JOIN', 'ON', 'VALUES',
      'INSERT INTO', 'UPDATE', 'SET', 'DELETE FROM', 'CREATE TABLE', 'LIMIT',
    ];
    let text = normalized.trim();
    for (const kw of keywords) {
      const rx = new RegExp(`\\b${kw}\\b`, 'gi');
      text = text.replace(rx, kw);
    }
    const cleanedLines = text
      .split('\n')
      .map((l) => l.trim().replace(/\s+/g, ' '))
      .filter((l, idx, arr) => l !== '' || (idx > 0 && arr[idx - 1] !== ''));
    return cleanedLines.join('\n') + '\n';
  }

  // Brace-based languages (C, C++, Java, JavaScript, HTML/CSS)
  const out: string[] = [];
  let depth = 0;
  let blankRun = 0;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed === '') {
      blankRun++;
      if (blankRun <= 1 && out.length > 0) out.push('');
      continue;
    }
    blankRun = 0;

    // Dedent lines beginning with closing brace or closing HTML tag
    const startsCloseBrace = /^[\}\])]/.test(trimmed);
    const startsCloseTag = language === 'HTML/CSS' && /^<\//.test(trimmed);
    if ((startsCloseBrace || startsCloseTag) && depth > 0) {
      depth--;
    }

    out.push(unit.repeat(depth) + trimmed);

    // Strip string literals & line comments before counting braces
    const stripped = trimmed
      .replace(/\/\/.*$/, '')
      .replace(/"(?:\\.|[^"\\])*"/g, '')
      .replace(/'(?:\\.|[^'\\])*'/g, '');

    if (language === 'HTML/CSS' && stripped.startsWith('<')) {
      const isOpeningTag = /^<[a-zA-Z][^/>]*>$/.test(stripped) && !/^<(br|hr|img|input|meta|link)\b/i.test(stripped);
      if (isOpeningTag) depth++;
    } else {
      const opens = (stripped.match(/\{/g) || []).length;
      const closes = (stripped.match(/\}/g) || []).length;
      const delta = startsCloseBrace ? opens - Math.max(0, closes - 1) : opens - closes;
      depth = Math.max(0, depth + delta);
    }
  }

  return out.join('\n').trim() + '\n';
}

export function detectLanguageFromFileName(fileName: string): LabLanguage | null {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'c':
    case 'h':
      return 'C';
    case 'cpp':
    case 'cc':
    case 'cxx':
    case 'hpp':
      return 'C++';
    case 'java':
      return 'Java';
    case 'py':
      return 'Python';
    case 'js':
    case 'jsx':
    case 'ts':
    case 'tsx':
    case 'mjs':
      return 'JavaScript';
    case 'sql':
      return 'SQL';
    case 'html':
    case 'htm':
    case 'css':
    case 'scss':
      return 'HTML/CSS';
    default:
      return null;
  }
}
