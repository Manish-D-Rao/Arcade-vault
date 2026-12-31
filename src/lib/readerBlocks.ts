export type ReaderBlock =
  | { type: 'hook'; text: string }
  | { type: 'key'; text: string }
  | { type: 'bullets'; items: string[] }
  | { type: 'code'; text: string }
  | { type: 'prose'; text: string };

/** Splits note/interview text into scannable bite-sized comic-zine blocks */
export function parseReaderBlocks(raw: string): ReaderBlock[] {
  const trimmed = raw.trim();
  if (!trimmed) {
    return [{ type: 'prose', text: 'Nothing written here yet. Click Edit to type or dictate your quick summary.' }];
  }

  const blocks: ReaderBlock[] = [];
  const codeFenceRegex = /```[\s\S]*?```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  const pushTextChunk = (chunk: string) => {
    const paragraphs = chunk.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    for (const para of paragraphs) {
      const lines = para.split('\n').map((l) => l.trim()).filter(Boolean);
      const isBulletList = lines.length >= 2 && lines.every((l) => /^([-*•]|\d+[.)])\s+/.test(l));

      if (isBulletList) {
        blocks.push({
          type: 'bullets',
          items: lines.map((l) => l.replace(/^([-*•]|\d+[.)])\s+/, '')),
        });
      } else if (/^(key|tip|takeaway|note|remember|formula|complexity)\s*:/i.test(para)) {
        blocks.push({ type: 'key', text: para });
      } else if (blocks.length === 0 && para.length <= 260) {
        blocks.push({ type: 'hook', text: para });
      } else {
        blocks.push({ type: 'prose', text: para });
      }
    }
  };

  while ((match = codeFenceRegex.exec(trimmed)) !== null) {
    if (match.index > lastIndex) {
      pushTextChunk(trimmed.slice(lastIndex, match.index));
    }
    const cleanCode = match[0].replace(/^```[a-zA-Z0-9+#-]*\n?/, '').replace(/\n?```$/, '');
    blocks.push({ type: 'code', text: cleanCode.trim() });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < trimmed.length) {
    pushTextChunk(trimmed.slice(lastIndex));
  }

  return blocks;
}

export function blockToSpeechText(block: ReaderBlock): string {
  if (block.type === 'bullets') {
    return block.items.join('. ');
  }
  if (block.type === 'code') {
    return 'Code snippet on screen.';
  }
  return block.text;
}

export function estimateReadTimeLabel(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (words <= 45) return '30 sec read';
  if (words <= 140) return '60 sec read';
  const mins = Math.max(2, Math.ceil(words / 180));
  return `${mins} min read`;
}

export function buildOneBitePreview(text: string, maxChars = 190): string {
  const cleaned = text.replace(/```[\s\S]*?```/g, '[code snippet]').replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxChars) return cleaned;
  return cleaned.slice(0, maxChars).replace(/\s+\S*$/, '') + '...';
}
