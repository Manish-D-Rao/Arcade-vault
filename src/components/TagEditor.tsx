import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { MAX_LEN, clampTags } from '../types';
import { VoiceInput } from './VoiceField';

interface TagEditorProps {
  tags: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
}

export function TagEditor({ tags, onChange, placeholder = 'Add tag (e.g. viva, dsa)' }: TagEditorProps) {
  const [draft, setDraft] = useState('');

  const addTag = (raw: string) => {
    const parts = raw.split(/[,\n]+/).map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return;
    onChange(clampTags([...tags, ...parts]));
    setDraft('');
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <VoiceInput
          value={draft}
          onChange={setDraft}
          placeholder={placeholder}
          maxLength={MAX_LEN.tagItem}
          ariaLabel="Add tag"
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              addTag(draft);
            }
          }}
        />
        <button
          type="button"
          onClick={() => addTag(draft)}
          disabled={!draft.trim() || tags.length >= MAX_LEN.maxTags}
          className="comic-btn comic-btn-secondary px-3 py-2 text-xs shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Add
        </button>
      </div>
      {tags.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" style={{ color: 'var(--text-muted)' }}>
          {tags.map((tag) => (
            <span key={tag} className="inline-flex items-center gap-1 font-medium" style={{ color: 'var(--accent-primary)' }}>
              #{tag}
              <button
                type="button"
                onClick={() => onChange(tags.filter((t) => t !== tag))}
                aria-label={`Remove tag ${tag}`}
                className="hover:opacity-75 cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
          <span>· {tags.length}/{MAX_LEN.maxTags}</span>
        </div>
      )}
    </div>
  );
}
