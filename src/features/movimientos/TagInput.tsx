import { useState, type KeyboardEvent } from 'react';
import { X } from 'lucide-react';
import { Input } from '@/ui';
import './movimientos-feature.css';

const MAX_TAGS = 10;

function normalize(tag: string): string {
  return tag.trim().replace(/^#+/, '').toLowerCase();
}

export interface TagInputProps {
  value: string[];
  onChange: (tags: string[]) => void;
  /** Etiquetas ya usadas, para proponerlas. */
  suggestions?: readonly string[];
  /** Texto a medio escribir; se expone para que el formulario lo incorpore al guardar. */
  draft: string;
  onDraftChange: (draft: string) => void;
  disabled?: boolean;
}

/** Añade `draft` a la lista si aporta una etiqueta nueva. */
export function mergeTagDraft(tags: readonly string[], draft: string): string[] {
  const next = [...tags];
  for (const piece of draft.split(',')) {
    const tag = normalize(piece);
    if (tag !== '' && !next.includes(tag)) next.push(tag);
  }
  return next;
}

/**
 * Editor de etiquetas: se escriben separadas por comas o Intro; cada una queda
 * como una ficha que se puede quitar. Va dentro de un `<Field>`.
 */
export function TagInput({ value, onChange, suggestions = [], draft, onDraftChange, disabled }: TagInputProps) {
  const [focused, setFocused] = useState(false);
  const full = value.length >= MAX_TAGS;

  const commit = (text: string) => {
    const next = mergeTagDraft(value, text).slice(0, MAX_TAGS);
    if (next.length !== value.length) onChange(next);
    onDraftChange('');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      if (draft.trim() !== '') {
        event.preventDefault();
        commit(draft);
      } else if (event.key === ',') {
        event.preventDefault();
      }
    } else if (event.key === 'Backspace' && draft === '' && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  };

  const needle = normalize(draft);
  const proposed = suggestions
    .filter((tag) => !value.includes(tag) && (needle === '' || tag.includes(needle)))
    .slice(0, 8);

  return (
    <div className="mov-tags">
      {value.length > 0 && (
        <ul className="mov-tags__list" aria-label="Etiquetas añadidas">
          {value.map((tag) => (
            <li key={tag}>
              <button
                type="button"
                className="mov-chip mov-chip--removable"
                onClick={() => onChange(value.filter((other) => other !== tag))}
                disabled={disabled}
                aria-label={`Quitar la etiqueta ${tag}`}
              >
                #{tag}
                <X aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Input
        value={draft}
        onChange={(event) => onDraftChange(event.currentTarget.value)}
        onKeyDown={onKeyDown}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          if (draft.trim() !== '') commit(draft);
        }}
        placeholder={full ? 'Máximo de etiquetas alcanzado' : 'Escribe y pulsa Intro'}
        disabled={disabled || full}
        maxLength={30}
        autoComplete="off"
        autoCapitalize="none"
        enterKeyHint="done"
      />
      {!full && proposed.length > 0 && (focused || needle !== '' || value.length === 0) && (
        <ul className="mov-tags__list" aria-label="Etiquetas usadas antes">
          {proposed.map((tag) => (
            <li key={tag}>
              <button
                type="button"
                className="mov-chip"
                // Evita que el campo pierda el foco (y confirme el borrador) antes del clic.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onChange([...value, tag].slice(0, MAX_TAGS));
                  onDraftChange('');
                }}
                disabled={disabled}
              >
                #{tag}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
