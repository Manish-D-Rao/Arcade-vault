import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MAX_TEXT_CHARS = 45000;
const MAX_KEY_CHARS = 16000;
const MAX_PDF_BASE64_CHARS = 14_000_000; // ~10 MB raw PDF

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const MCQ_EXTRACT_SCHEMA = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: {
            type: 'integer',
            description: 'Question number as written in the source document (1, 2, 3...).',
          },
          question: {
            type: 'string',
            description: 'Complete clean question stem without leading question number.',
          },
          options: {
            type: 'array',
            items: { type: 'string' },
            description: 'Exactly 4 answer option texts in A, B, C, D order without A)/B)/C)/D) prefixes.',
          },
          answerIndex: {
            type: ['integer', 'null'],
            description: '0 for A, 1 for B, 2 for C, 3 for D, or null if the answer is not indicated.',
          },
          explanation: {
            type: 'string',
            description: 'Brief explanation or rationale if present in the source, otherwise empty string.',
          },
        },
        required: ['id', 'question', 'options', 'answerIndex', 'explanation'],
      },
    },
  },
  required: ['questions'],
};

const ANSWER_KEY_SCHEMA = {
  type: 'object',
  properties: {
    answers: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'integer', description: 'Question number.' },
          answerIndex: { type: 'integer', description: '0 for A, 1 for B, 2 for C, 3 for D.' },
        },
        required: ['id', 'answerIndex'],
      },
    },
  },
  required: ['answers'],
};

const EXTRACT_SYSTEM_INSTRUCTION = `You are a precise academic document parser converting multiple-choice questions (MCQs) into clean structured JSON.
Rules:
1. Extract EVERY MCQ found in the input without skipping, summarizing, or inventing questions.
2. Preserve each question's original numbering in "id" when visible; otherwise number sequentially starting at the provided startId.
3. Strip leading numbering ("1.", "Q1)", "12 -") from "question" and strip option letters ("A)", "(b)", "C.", "d-") from each item in "options".
4. Always return 4 options in A, B, C, D order whenever present. If a question has fewer than 4 options, keep what is in the source without fabricating fake distractors.
5. Auto-detect the correct answer from ANY format: inline markers ("Ans: B", "Answer: (c)", "Correct: D"), asterisks or "[CORRECT]" markers, checkmarks, bold/highlight cues described in text, or the provided Answer Key Hint. Convert A->0, B->1, C->2, D->3. Also match by option text if the answer writes the text instead of a letter. If genuinely absent, set answerIndex to null.
6. Include any explanation/solution line present in the source in "explanation"; otherwise use "".
7. Fix broken PDF line wraps and stray whitespace inside question stems and options so text reads naturally.`;

// Lightweight in-memory rate guard (per-IP window)
const rateMap = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = rateMap.get(ip);
  if (!entry || now > entry.resetAt) {
    rateMap.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 40) return false;
  entry.count += 1;
  return true;
}

interface CleanMcq {
  id: number;
  question: string;
  options: string[];
  answerIndex: number | null;
  explanation: string;
}

function sanitizeQuestions(rawList: unknown, fallbackStartId = 1): CleanMcq[] {
  if (!Array.isArray(rawList)) return [];
  const results: CleanMcq[] = [];
  rawList.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const question = typeof obj.question === 'string' ? obj.question.trim() : '';
    if (!question) return;

    const optionsRaw = Array.isArray(obj.options) ? obj.options : [];
    const options = optionsRaw
      .map((o) => (typeof o === 'string' ? o.trim() : String(o ?? '').trim()))
      .filter((o) => o.length > 0)
      .slice(0, 6);

    const parsedId =
      typeof obj.id === 'number' && Number.isFinite(obj.id) && obj.id > 0
        ? Math.floor(obj.id)
        : fallbackStartId + idx;

    let answerIndex: number | null = null;
    if (
      typeof obj.answerIndex === 'number' &&
      Number.isInteger(obj.answerIndex) &&
      obj.answerIndex >= 0 &&
      obj.answerIndex < options.length
    ) {
      answerIndex = obj.answerIndex;
    }

    const explanation = typeof obj.explanation === 'string' ? obj.explanation.trim().slice(0, 2000) : '';

    results.push({
      id: parsedId,
      question: question.slice(0, 2000),
      options: options.map((o) => o.slice(0, 600)),
      answerIndex,
      explanation,
    });
  });
  return results;
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err ?? 'Request failed');
  const lower = raw.toLowerCase();
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 403,
      message: 'Gemini API key is missing or invalid. Check your key in Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'API rate limit reached. Wait a moment and retry.',
    };
  }
  return {
    status: 500,
    message: 'Could not complete the AI request right now. Please try again.',
  };
}

async function runWithRetry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('403') || msg.includes('api_key_invalid')) throw err;
      if (i < attempts - 1) {
        await new Promise((r) => setTimeout(r, 700 * (i + 1)));
      }
    }
  }
  throw lastErr;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '16mb' }));

  app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/drive/public/:fileId', async (req, res) => {
    const fileId = typeof req.params.fileId === 'string' ? req.params.fileId.trim() : '';
    if (!/^[a-zA-Z0-9_-]{10,120}$/.test(fileId)) {
      res.status(400).json({ error: 'Invalid shared Google Drive file ID.' });
      return;
    }

    const encodedId = encodeURIComponent(fileId);
    const candidateUrls = [
      `https://drive.google.com/uc?export=download&id=${encodedId}`,
      `https://drive.usercontent.google.com/download?id=${encodedId}&export=download&confirm=t`,
    ];

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      let lastStatus = 502;
      let sawHtmlInterstitial = false;
      let sawInvalidJson = false;

      for (const driveUrl of candidateUrls) {
        const upstream = await fetch(driveUrl, {
          method: 'GET',
          redirect: 'follow',
          signal: controller.signal,
          headers: {
            Accept: 'application/json, text/plain, */*',
            'User-Agent': 'ArcadeVault-PublicViewer/1.0',
          },
        });

        if (upstream.status === 404) {
          res.status(404).json({ error: 'Shared vault file was not found in Google Drive.' });
          return;
        }
        if (upstream.status === 401 || upstream.status === 403) {
          res.status(403).json({
            error:
              'This ArcadeVault folder is not public yet. Ask the owner to set their ArcadeVault folder in Google Drive to "Anyone with the link (Viewer)".',
          });
          return;
        }
        if (!upstream.ok) {
          lastStatus = upstream.status;
          continue;
        }

        const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
        const rawText = await upstream.text();
        if (rawText.length > 6_000_000) {
          res.status(413).json({ error: 'Shared vault JSON is too large to load directly.' });
          return;
        }

        const trimmed = rawText.trim();
        const looksHtml =
          contentType.includes('text/html') ||
          trimmed.startsWith('<!DOCTYPE') ||
          trimmed.startsWith('<html') ||
          trimmed.startsWith('<HTML');

        if (looksHtml) {
          sawHtmlInterstitial = true;
          continue;
        }

        try {
          const parsed = JSON.parse(trimmed) as unknown;
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.json(parsed);
          return;
        } catch {
          sawInvalidJson = true;
          continue;
        }
      }

      if (sawHtmlInterstitial) {
        res.status(403).json({
          error:
            'This ArcadeVault folder is still Restricted in Google Drive. Ask the owner to set their ArcadeVault folder to "Anyone with the link (Viewer)".',
        });
        return;
      }
      if (sawInvalidJson) {
        res.status(422).json({ error: 'Shared Google Drive link did not return valid vault JSON.' });
        return;
      }
      res.status(502).json({ error: `Could not read shared Google Drive vault (HTTP ${lastStatus}).` });
    } catch (err) {
      const msg = err instanceof Error && err.name === 'AbortError'
        ? 'Timed out waiting for Google Drive. Please try again.'
        : 'Could not load shared Google Drive vault right now.';
      res.status(502).json({ error: msg });
    } finally {
      clearTimeout(timer);
    }
  });

  app.post('/api/mcq/extract', async (req, res) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({ error: 'Too many extraction requests. Please wait a minute and try again.' });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Server extraction key is not configured. Check GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid request body.' });
      return;
    }

    const mode = body.mode;

    try {
      if (mode === 'text') {
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        const answerKeyHint = typeof body.answerKeyHint === 'string' ? body.answerKeyHint.trim().slice(0, MAX_KEY_CHARS) : '';
        const startId =
          typeof body.startId === 'number' && Number.isFinite(body.startId) && body.startId > 0
            ? Math.floor(body.startId)
            : 1;

        if (!text) {
          res.status(400).json({ error: 'Missing document text for extraction.' });
          return;
        }
        if (text.length > MAX_TEXT_CHARS) {
          res.status(413).json({ error: 'Text chunk is too large. Split the document into smaller batches.' });
          return;
        }

        const userPrompt = [
          `Extract every MCQ from the following document text chunk. If questions are unnumbered, start numbering at ${startId}.`,
          answerKeyHint ? `\nAnswer Key Hint (use this to match answers by question number when inline answers are absent):\n${answerKeyHint}` : '',
          `\n---\nDOCUMENT CHUNK:\n${text}\n---`,
        ].join('\n');

        const interaction = await runWithRetry(() =>
          ai.interactions.create({
            model: 'gemini-helium',
            system_instruction: EXTRACT_SYSTEM_INSTRUCTION,
            input: userPrompt,
            generation_config: { thinking_level: 'low' },
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: MCQ_EXTRACT_SCHEMA,
            },
            store: false,
          })
        );

        const rawJson = interaction.output_text?.trim() || '{"questions":[]}';
        const parsed = JSON.parse(rawJson) as { questions?: unknown };
        const questions = sanitizeQuestions(parsed.questions, startId);
        res.json({ questions });
        return;
      }

      if (mode === 'pdf') {
        const data = typeof body.data === 'string' ? body.data.trim() : '';
        const startId =
          typeof body.startId === 'number' && Number.isFinite(body.startId) && body.startId > 0
            ? Math.floor(body.startId)
            : 1;

        if (!data) {
          res.status(400).json({ error: 'Missing PDF data.' });
          return;
        }
        if (data.length > MAX_PDF_BASE64_CHARS) {
          res.status(413).json({ error: 'PDF is too large for direct OCR extraction (max ~10 MB). Split it into smaller PDFs or copy the text.' });
          return;
        }
        // Strip optional data URL prefix if sent
        const base64Clean = data.includes(',') ? data.split(',').pop() || '' : data;
        if (!/^[A-Za-z0-9+/=\s]+$/.test(base64Clean)) {
          res.status(400).json({ error: 'Invalid base64 PDF encoding.' });
          return;
        }

        const interaction = await runWithRetry(() =>
          ai.interactions.create({
            model: 'gemini-helium',
            system_instruction: EXTRACT_SYSTEM_INSTRUCTION,
            input: [
              {
                type: 'document',
                mime_type: 'application/pdf',
                data: base64Clean,
              },
              {
                type: 'text',
                text: `Extract every MCQ from this PDF document into clean JSON. Pay attention to bold, underlined, highlighted, or circled options, inline answer lines, and any answer key table at the end. If questions lack numbers, start numbering at ${startId}.`,
              },
            ],
            generation_config: { thinking_level: 'low' },
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: MCQ_EXTRACT_SCHEMA,
            },
            store: false,
          })
        );

        const rawJson = interaction.output_text?.trim() || '{"questions":[]}';
        const parsed = JSON.parse(rawJson) as { questions?: unknown };
        const questions = sanitizeQuestions(parsed.questions, startId);
        res.json({ questions });
        return;
      }

      if (mode === 'answerKey') {
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (!text) {
          res.status(400).json({ error: 'Missing answer key text.' });
          return;
        }
        if (text.length > MAX_TEXT_CHARS) {
          res.status(413).json({ error: 'Answer key text is too large.' });
          return;
        }

        const interaction = await runWithRetry(() =>
          ai.interactions.create({
            model: 'gemini-helium',
            system_instruction:
              'Parse the provided MCQ answer key into pairs of question number (id) and answerIndex (0=A, 1=B, 2=C, 3=D). Ignore headers and non-answer commentary.',
            input: `Extract all question-to-answer mappings:\n\n${text}`,
            generation_config: { thinking_level: 'minimal' },
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: ANSWER_KEY_SCHEMA,
            },
            store: false,
          })
        );

        const rawJson = interaction.output_text?.trim() || '{"answers":[]}';
        const parsed = JSON.parse(rawJson) as { answers?: unknown };
        const rawAnswers = Array.isArray(parsed.answers) ? parsed.answers : [];
        const answers = rawAnswers
          .map((a) => {
            if (!a || typeof a !== 'object') return null;
            const obj = a as Record<string, unknown>;
            const id = typeof obj.id === 'number' && Number.isFinite(obj.id) ? Math.floor(obj.id) : 0;
            const idx = typeof obj.answerIndex === 'number' && Number.isInteger(obj.answerIndex) ? obj.answerIndex : -1;
            if (id <= 0 || idx < 0 || idx > 3) return null;
            return { id, answerIndex: idx };
          })
          .filter((x): x is { id: number; answerIndex: number } => x !== null);

        res.json({ answers });
        return;
      }

      res.status(400).json({ error: 'Unsupported extraction mode. Use "text", "pdf", or "answerKey".' });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      console.error('[mcq/extract]', err instanceof Error ? err.message : err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/mcq/explain', async (req, res) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Server Gemini API key is not configured. Check GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid request body.' });
      return;
    }

    const question = typeof body.question === 'string' ? body.question.trim().slice(0, 2000) : '';
    const optionsRaw = Array.isArray(body.options) ? body.options : [];
    const options = optionsRaw
      .map((o) => (typeof o === 'string' ? o.trim().slice(0, 600) : ''))
      .filter((o) => o.length > 0)
      .slice(0, 6);
    const answerIndex =
      typeof body.answerIndex === 'number' && Number.isInteger(body.answerIndex)
        ? body.answerIndex
        : -1;
    const wrongIndex =
      typeof body.wrongIndex === 'number' && Number.isInteger(body.wrongIndex) && body.wrongIndex >= 0 && body.wrongIndex < options.length
        ? body.wrongIndex
        : null;

    if (!question || options.length < 2 || answerIndex < 0 || answerIndex >= options.length) {
      res.status(400).json({ error: 'Valid question, options, and answerIndex are required.' });
      return;
    }

    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
    const formattedOptions = options.map((opt, idx) => `${letters[idx] ?? idx + 1}) ${opt}`).join('\n');
    const correctLabel = `${letters[answerIndex] ?? answerIndex + 1}) ${options[answerIndex]}`;
    const wrongLine =
      wrongIndex !== null && wrongIndex !== answerIndex
        ? `Student initially picked the wrong option: ${letters[wrongIndex] ?? wrongIndex + 1}) ${options[wrongIndex]}`
        : '';

    try {
      const interaction = await runWithRetry(() =>
        ai.interactions.create({
          model: 'gemini-helium',
          system_instruction:
            'You are a concise computer science tutor. Respond with strictly 2 short plain-text sentences (no markdown, no bullets, no headings). Sentence 1 explains why the correct answer is right. Sentence 2 clarifies the core misconception or why the student\'s wrong choice is incorrect (if provided).',
          input: [
            `Question: ${question}`,
            `Options:\n${formattedOptions}`,
            `Correct Answer: ${correctLabel}`,
            wrongLine,
          ]
            .filter(Boolean)
            .join('\n\n'),
          generation_config: { thinking_level: 'minimal' },
          store: false,
        })
      );

      const explanation = (interaction.output_text ?? '').replace(/\s+/g, ' ').trim().slice(0, 1000);
      if (!explanation) {
        res.status(502).json({ error: 'Could not generate an explanation right now. Please try again.' });
        return;
      }

      res.json({ explanation });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      console.error('[mcq/explain]', err instanceof Error ? err.message : err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/lab/clarify', async (req, res) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Server Gemini API key is not configured. Check GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid request body.' });
      return;
    }

    const language = typeof body.language === 'string' ? body.language.trim().slice(0, 40) : 'code';
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
    const code = typeof body.code === 'string' ? body.code.slice(0, 25000) : '';
    const selectedSnippet = typeof body.selectedSnippet === 'string' ? body.selectedSnippet.trim().slice(0, 8000) : '';
    const question = typeof body.question === 'string' ? body.question.trim().slice(0, 1000) : '';

    if (!question) {
      res.status(400).json({ error: 'Type or pick a question about your code.' });
      return;
    }
    if (!code.trim() && !selectedSnippet) {
      res.status(400).json({ error: 'Add some code in the editor first before asking for clarification.' });
      return;
    }

    try {
      const interaction = await runWithRetry(() =>
        ai.interactions.create({
          model: 'gemini-helium',
          system_instruction:
            'You are a concise, practical computer science lab tutor helping a student understand, debug, or prepare viva answers right inside their built-in code editor. Answer clearly in plain text (short paragraphs or numbered lines, no markdown tables or fluff). If a selected snippet is provided, focus directly on those lines using the full program for context. When suggesting a code fix, show the corrected lines clearly.',
          input: [
            title ? `Program: ${title}` : '',
            `Language: ${language}`,
            selectedSnippet ? `SELECTED SNIPPET TO FOCUS ON:\n${selectedSnippet}` : '',
            code.trim() ? `FULL CODE:\n${code}` : '',
            `STUDENT QUESTION:\n${question}`,
          ]
            .filter(Boolean)
            .join('\n\n'),
          generation_config: { thinking_level: 'low' },
          store: false,
        })
      );

      const answer = (interaction.output_text ?? '').trim().slice(0, 4000);
      if (!answer) {
        res.status(502).json({ error: 'No clarification returned. Please try again.' });
        return;
      }

      res.json({ answer });
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      console.error('[lab/clarify]', err instanceof Error ? err.message : err);
      res.status(status).json({ error: message });
    }
  });

  // Mount Vite middleware in dev, or static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ArcadeVault server running on http://localhost:${PORT}`);
  });
}

void startServer();
