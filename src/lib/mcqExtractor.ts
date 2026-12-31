import * as mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { MAX_LEN, type McqDeckJson, type McqQuestion } from '../types';
import { getApiUrl } from './apiConfig';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ExtractionProgress {
  stage: 'reading' | 'key' | 'extracting' | 'validating';
  current: number;
  total: number;
  foundCount: number;
  message: string;
}

export interface ExtractionResult {
  title: string;
  subject: string;
  sourceName: string;
  questions: McqQuestion[];
  usedScannedPdfFallback: boolean;
  answerKeyApplied: number;
}

export function stripFileExtension(name: string): string {
  return name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
}

export function triggerJsonDownload(deck: McqDeckJson, customFilename?: string): void {
  const safeName = customFilename
    ? customFilename.replace(/[^a-z0-9._-]+/gi, '-').replace(/\.json$/i, '')
    : (deck.title || 'mcq-deck')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60) || 'mcq-deck';

  const payload = JSON.stringify(deck, null, 2);
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const MCQ_JSON_TEMPLATE: McqDeckJson = {
  title: 'Your Subject Unit 1 MCQs',
  subject: 'Subject Name',
  questions: [
    {
      id: 1,
      question: 'Which phase of a compiler converts the character stream into tokens?',
      options: [
        'Syntax analysis',
        'Lexical analysis',
        'Semantic analysis',
        'Code optimization',
      ],
      answerIndex: 1,
      explanation: 'Optional note shown in Read mode and after answering in Practice mode.',
    },
    {
      id: 2,
      question: 'What is the time complexity of binary search on a sorted array of n items?',
      options: [
        'O(n)',
        'O(n log n)',
        'O(log n)',
        'O(1)',
      ],
      answerIndex: 2,
      explanation: 'Each comparison halves the remaining search interval.',
    },
    {
      id: 3,
      question: 'Replace this text with your third question (set answerIndex to 0=A, 1=B, 2=C, 3=D, or null if unknown).',
      options: [
        'Option A text',
        'Option B text',
        'Option C text',
        'Option D text',
      ],
      answerIndex: 0,
      explanation: '',
    },
  ],
};

export function triggerTemplateDownload(): void {
  triggerJsonDownload(MCQ_JSON_TEMPLATE, 'mcq-template');
}

/**
 * Validates and normalizes either:
 * - { title, subject, questions: [...] }
 * - raw array [...] of MCQ objects
 */
export function parseAndValidateMcqJson(
  rawText: string,
  fallbackTitle = 'Imported MCQ Deck',
  fallbackSubject = ''
): { ok: true; deck: McqDeckJson; warnings: string[] } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      ok: false,
      error: `Invalid JSON syntax: ${err instanceof Error ? err.message : 'Unable to parse.'}`,
    };
  }

  let title = fallbackTitle;
  let subject = fallbackSubject;
  let rawQuestions: unknown;

  if (Array.isArray(parsed)) {
    rawQuestions = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (typeof obj.title === 'string' && obj.title.trim()) title = obj.title.trim();
    if (typeof obj.subject === 'string') subject = obj.subject.trim();
    rawQuestions = obj.questions;
  } else {
    return { ok: false, error: 'JSON must be an object with a "questions" array or an array of MCQs.' };
  }

  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
    return { ok: false, error: 'No questions found inside the "questions" array.' };
  }

  const questions: McqQuestion[] = [];
  const warnings: string[] = [];
  const usedIds = new Set<number>();

  rawQuestions.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const stem = typeof obj.question === 'string' ? obj.question.trim() : '';
    if (!stem) {
      warnings.push(`Skipped item #${idx + 1} (missing question text).`);
      return;
    }

    const rawOpts = Array.isArray(obj.options) ? obj.options : [];
    const options = rawOpts
      .map((o) => (typeof o === 'string' ? o.trim() : String(o ?? '').trim()))
      .filter((o) => o.length > 0)
      .slice(0, 6);

    if (options.length < 2) {
      warnings.push(`Question ${idx + 1} has fewer than 2 options.`);
      return;
    }

    let id =
      typeof obj.id === 'number' && Number.isFinite(obj.id) && obj.id > 0
        ? Math.floor(obj.id)
        : idx + 1;
    while (usedIds.has(id)) id += 1;
    usedIds.add(id);

    let answerIndex: number | null = null;
    if (
      typeof obj.answerIndex === 'number' &&
      Number.isInteger(obj.answerIndex) &&
      obj.answerIndex >= 0 &&
      obj.answerIndex < options.length
    ) {
      answerIndex = obj.answerIndex;
    } else if (typeof obj.answer === 'string' && obj.answer.trim()) {
      const ans = obj.answer.trim();
      const letterMatch = ans.match(/^\(?([A-Fa-f])\)?[.):]?$/);
      if (letterMatch) {
        const mapped = letterMatch[1].toUpperCase().charCodeAt(0) - 65;
        if (mapped >= 0 && mapped < options.length) answerIndex = mapped;
      } else {
        const byText = options.findIndex((o) => o.toLowerCase() === ans.toLowerCase());
        if (byText >= 0) answerIndex = byText;
      }
    }

    const explanation = typeof obj.explanation === 'string' ? obj.explanation.trim().slice(0, 2000) : '';

    questions.push({
      id,
      question: stem.slice(0, 2000),
      options: options.map((o) => o.slice(0, 600)),
      answerIndex,
      explanation,
    });
  });

  if (questions.length === 0) {
    return { ok: false, error: 'No valid MCQ entries found after checking question text and options.' };
  }

  const trimmed = questions.slice(0, MAX_LEN.mcqMaxQuestions);
  const serializedLen = JSON.stringify(trimmed).length;
  if (serializedLen > MAX_LEN.mcqQuestionsJson) {
    return {
      ok: false,
      error: `This deck is too large for a single saved deck (${Math.round(serializedLen / 1024)} KB, max ~440 KB). Split it into two smaller decks.`,
    };
  }

  const missingAnswers = trimmed.filter((q) => q.answerIndex === null).length;
  if (missingAnswers > 0) {
    warnings.push(`${missingAnswers} question${missingAnswers > 1 ? 's' : ''} are missing a verified answer.`);
  }
  const notFour = trimmed.filter((q) => q.options.length !== 4).length;
  if (notFour > 0) {
    warnings.push(`${notFour} question${notFour > 1 ? 's' : ''} do not have exactly 4 options.`);
  }

  return {
    ok: true,
    deck: {
      title: title.slice(0, MAX_LEN.title),
      subject: subject.slice(0, MAX_LEN.subject),
      questions: trimmed,
    },
    warnings,
  };
}

/** Extract text from PDF using pdfjs-dist preserving line breaks nicely */
async function extractPdfText(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const doc = await pdfjsLib.getDocument({ data: buffer }).promise;
  const pageTexts: string[] = [];

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    let lastY: number | null = null;
    const lines: string[] = [];
    let currentLine = '';

    for (const item of content.items) {
      if (!('str' in item)) continue;
      const y = Array.isArray(item.transform) ? item.transform[5] : 0;
      if (lastY !== null && Math.abs(y - lastY) > 4) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = item.str;
      } else {
        currentLine += currentLine && item.str && !currentLine.endsWith(' ') && !item.str.startsWith(' ')
          ? ` ${item.str}`
          : item.str;
      }
      lastY = y;
    }
    if (currentLine.trim()) lines.push(currentLine.trim());
    pageTexts.push(lines.join('\n'));
  }

  return pageTexts.join('\n\n').trim();
}

/** Extract raw text from a Word (.docx) file using mammoth */
async function extractDocxText(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer: buffer });
  return result.value.trim();
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const base64 = res.includes(',') ? res.split(',').pop() || '' : res;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Could not read PDF file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Separates a trailing "Answer Key" section from the main questions body
 * when a document lists answers at the end (e.g. "Answer Key", "Solutions", "Answers").
 */
function splitAnswerKeySection(fullText: string): { body: string; answerKeyText: string } {
  const lines = fullText.split(/\r?\n/);
  const headingRegex = /^(?:#*\s*)?(?:answer\s*key|answers?\s*(?:sheet|list)?|correct\s*answers|solutions?\s*key|key\s*to\s*answers)\s*:?\s*$/i;

  // Search from 40% onward so we don't accidentally match a table of contents line
  const minIdx = Math.floor(lines.length * 0.35);
  let keyStart = -1;
  for (let i = lines.length - 1; i >= minIdx; i--) {
    const trimmed = lines[i].trim();
    if (headingRegex.test(trimmed)) {
      keyStart = i;
      break;
    }
  }

  if (keyStart < 0) {
    return { body: fullText, answerKeyText: '' };
  }

  const keyPart = lines.slice(keyStart).join('\n').trim();
  // Guard: only split if there's actually content after the heading
  if (keyPart.length < 10) {
    return { body: fullText, answerKeyText: '' };
  }
  return {
    body: lines.slice(0, keyStart).join('\n').trim(),
    answerKeyText: keyPart,
  };
}

/**
 * Splits a large MCQ document body into ~10,000-character chunks
 * preferring question boundaries so questions aren't cut in half.
 */
function chunkMcqText(text: string, targetChars = 10500): string[] {
  const blocks = text.split(/\n(?=(?:Q\.?\s*)?\d{1,4}\s*[.):\-]\s+)/i);
  const chunks: string[] = [];
  let current = '';

  for (const block of blocks) {
    const part = block.trim();
    if (!part) continue;

    if (current.length > 0 && current.length + part.length + 2 > targetChars) {
      chunks.push(current.trim());
      current = part;
    } else {
      current = current ? `${current}\n\n${part}` : part;
    }

    // Hard-split any single enormous block lacking standard numbering
    while (current.length > targetChars * 1.45) {
      const cut = current.lastIndexOf('\n', targetChars);
      const idx = cut > targetChars * 0.5 ? cut : targetChars;
      chunks.push(current.slice(0, idx).trim());
      current = current.slice(idx).trim();
    }
  }

  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

/** Fast regex pass for simple trailing answer keys like "1. B  2-C  3) A" */
function parseSimpleAnswerKey(text: string): Map<number, number> {
  const map = new Map<number, number>();
  const regex = /(?:^|[\s,;|])(?:Q\.?\s*)?(\d{1,4})\s*[:.\-)\s]\s*\(?([A-Da-d])\)?(?=$|[\s,;|])/gm;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const qNum = Number(m[1]);
    const idx = m[2].toUpperCase().charCodeAt(0) - 65;
    if (qNum > 0 && idx >= 0 && idx <= 3 && !map.has(qNum)) {
      map.set(qNum, idx);
    }
  }
  return map;
}

async function postExtract(
  payload: Record<string, unknown>,
  signal?: AbortSignal
): Promise<Record<string, unknown>> {
  const res = await fetch(getApiUrl('/api/mcq/extract'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    // ignore json parse failure on error body
  }

  if (!res.ok) {
    const msg = typeof data.error === 'string' ? data.error : `Extraction failed (HTTP ${res.status}).`;
    throw new Error(msg);
  }
  return data;
}

export async function extractMcqsFromSource(opts: {
  file?: File;
  pastedText?: string;
  title?: string;
  subject?: string;
  signal?: AbortSignal;
  onProgress?: (p: ExtractionProgress) => void;
}): Promise<ExtractionResult> {
  const { file, pastedText, signal, onProgress } = opts;
  const sourceName = file?.name || 'Pasted Text';
  const defaultTitle = opts.title?.trim() || (file ? stripFileExtension(file.name) : 'Untitled MCQ Deck');
  const subject = opts.subject?.trim() || '';

  onProgress?.({
    stage: 'reading',
    current: 0,
    total: 1,
    foundCount: 0,
    message: `Reading ${sourceName}...`,
  });

  let rawText = (pastedText ?? '').trim();
  let isPdf = false;

  if (file) {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    isPdf = ext === 'pdf' || file.type === 'application/pdf';
    if (isPdf) {
      rawText = await extractPdfText(file);
    } else if (ext === 'docx' || file.type.includes('wordprocessingml')) {
      rawText = await extractDocxText(file);
    } else if (ext === 'doc') {
      throw new Error('Legacy .doc files are not directly readable. Save it as .docx or .pdf and upload again.');
    } else {
      rawText = (await file.text()).trim();
    }
  }

  // Fallback for scanned / image-only PDFs with almost no embedded text
  if (file && isPdf && rawText.length < 60) {
    if (file.size > 10 * 1024 * 1024) {
      throw new Error('This scanned PDF is larger than 10 MB. Split it into smaller parts and upload each part.');
    }
    onProgress?.({
      stage: 'extracting',
      current: 1,
      total: 1,
      foundCount: 0,
      message: 'Scanned PDF detected — running AI visual extraction...',
    });

    const base64 = await fileToBase64(file);
    const data = await postExtract({ mode: 'pdf', data: base64, startId: 1 }, signal);
    const questions = Array.isArray(data.questions) ? (data.questions as McqQuestion[]) : [];
    if (questions.length === 0) {
      throw new Error('Could not find MCQs inside this PDF. Check that pages are legible and try again.');
    }
    return {
      title: defaultTitle,
      subject,
      sourceName,
      questions,
      usedScannedPdfFallback: true,
      answerKeyApplied: 0,
    };
  }

  if (rawText.length < 20) {
    throw new Error('Not enough readable text found in this document.');
  }

  // Detect optional end-of-document Answer Key
  const { body, answerKeyText } = splitAnswerKeySection(rawText);
  const answerMap = new Map<number, number>();

  if (answerKeyText) {
    onProgress?.({
      stage: 'key',
      current: 0,
      total: 1,
      foundCount: 0,
      message: 'Detected end-of-document Answer Key — parsing...',
    });

    // Try fast local regex first, then ask Gemini to clean up messy table keys
    const quickMap = parseSimpleAnswerKey(answerKeyText);
    quickMap.forEach((v, k) => answerMap.set(k, v));

    if (answerMap.size < 5 && answerKeyText.length <= 40000) {
      try {
        const keyRes = await postExtract({ mode: 'answerKey', text: answerKeyText }, signal);
        const list = Array.isArray(keyRes.answers) ? (keyRes.answers as Array<{ id: number; answerIndex: number }>) : [];
        list.forEach((pair) => {
          if (pair && typeof pair.id === 'number' && typeof pair.answerIndex === 'number') {
            answerMap.set(pair.id, pair.answerIndex);
          }
        });
      } catch {
        // Keep whatever local regex extracted without aborting main extraction
      }
    }
  }

  const chunks = chunkMcqText(body, 10500);
  const collected: McqQuestion[] = [];
  const answerKeyHint = answerKeyText.slice(0, 12000);

  for (let i = 0; i < chunks.length; i++) {
    if (signal?.aborted) throw new Error('Extraction cancelled.');
    onProgress?.({
      stage: 'extracting',
      current: i + 1,
      total: chunks.length,
      foundCount: collected.length,
      message: `Extracting batch ${i + 1} of ${chunks.length}...`,
    });

    const res = await postExtract(
      {
        mode: 'text',
        text: chunks[i],
        answerKeyHint,
        startId: collected.length + 1,
      },
      signal
    );
    const batchQuestions = Array.isArray(res.questions) ? (res.questions as McqQuestion[]) : [];
    collected.push(...batchQuestions);
  }

  onProgress?.({
    stage: 'validating',
    current: chunks.length,
    total: chunks.length,
    foundCount: collected.length,
    message: 'Reconciling answers & validating JSON...',
  });

  // Reconcile end-of-document answer key & ensure unique clean IDs
  let answerKeyApplied = 0;
  const seenIds = new Set<number>();
  const finalQuestions: McqQuestion[] = [];

  for (let i = 0; i < collected.length; i++) {
    const q = collected[i];
    if (!q || !q.question || !Array.isArray(q.options) || q.options.length < 2) continue;

    let finalAnswer = q.answerIndex;
    if (finalAnswer === null && answerMap.has(q.id)) {
      const mapped = answerMap.get(q.id)!;
      if (mapped >= 0 && mapped < q.options.length) {
        finalAnswer = mapped;
        answerKeyApplied += 1;
      }
    }

    let id = q.id > 0 ? q.id : i + 1;
    while (seenIds.has(id)) id += 1;
    seenIds.add(id);

    finalQuestions.push({
      id,
      question: q.question.trim(),
      options: q.options.map((o) => o.trim()),
      answerIndex:
        typeof finalAnswer === 'number' && finalAnswer >= 0 && finalAnswer < q.options.length
          ? finalAnswer
          : null,
      explanation: (q.explanation || '').trim(),
    });
  }

  if (finalQuestions.length === 0) {
    throw new Error('No MCQs could be extracted from this file. Check the file format or paste a sample directly.');
  }

  return {
    title: defaultTitle,
    subject,
    sourceName,
    questions: finalQuestions.slice(0, MAX_LEN.mcqMaxQuestions),
    usedScannedPdfFallback: false,
    answerKeyApplied,
  };
}

export async function generateMcqExplanation(opts: {
  question: string;
  options: string[];
  answerIndex: number;
  wrongIndex?: number | null;
}): Promise<string> {
  const res = await fetch(getApiUrl('/api/mcq/explain'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      question: opts.question,
      options: opts.options,
      answerIndex: opts.answerIndex,
      wrongIndex: opts.wrongIndex ?? undefined,
    }),
  });

  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    // ignore non-JSON error bodies
  }

  if (!res.ok) {
    const msg = typeof data.error === 'string' ? data.error : `Could not generate explanation (HTTP ${res.status}).`;
    throw new Error(msg);
  }

  const explanation = typeof data.explanation === 'string' ? data.explanation.trim() : '';
  if (!explanation) {
    throw new Error('No explanation was returned. Please try again.');
  }
  return explanation;
}
