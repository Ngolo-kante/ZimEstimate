'use client';

import { useState, useRef, useEffect } from 'react';
import { Check, X, PencilSimple } from '@phosphor-icons/react';

interface InlineEditProps {
  value: string | number;
  onSave: (value: string | number) => void;
  type?: 'text' | 'number' | 'currency';
  label?: string;
  placeholder?: string;
  prefix?: string;
  suffix?: string;
  min?: number;
  max?: number;
  step?: number | 'any';
  className?: string;
  disabled?: boolean;
  preview?: (value: number) => string;
  formatDisplay?: (value: string | number) => string;
}

export default function InlineEdit({
  value,
  onSave,
  type = 'text',
  label,
  placeholder = 'Click to edit',
  prefix = '',
  suffix = '',
  min,
  max,
  step = 1,
  className = '',
  disabled = false,
  preview,
  formatDisplay,
}: InlineEditProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState(String(value));
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
      const editor = inputRef.current.closest('.inline-edit-container');
      if (editor && window.matchMedia('(max-width: 768px)').matches) {
        const rect = editor.getBoundingClientRect();
        if (rect.bottom > window.innerHeight - 132 || rect.top < 150) {
          editor.scrollIntoView({ block: 'center', behavior: 'instant' });
        }
      }
    }
  }, [isEditing]);

  useEffect(() => {
    setEditValue(String(value));
  }, [value]);

  const handleSave = () => {
    if (type !== 'text' && (!editValue.trim() || !inputRef.current?.checkValidity())) {
      handleCancel();
      return;
    }
    const newValue = type === 'number' || type === 'currency'
      ? Number(editValue)
      : editValue;
    if (newValue !== value) onSave(newValue);
    setIsEditing(false);
  };

  const handleCancel = () => {
    setEditValue(String(value));
    setIsEditing(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleSave();
    } else if (e.key === 'Escape') {
      handleCancel();
    }
  };

  const displayValue = formatDisplay
    ? formatDisplay(value)
    : `${prefix}${value}${suffix}`;

  if (disabled) {
    return (
      <span className={`inline-edit-display disabled ${className}`}>
        {displayValue || placeholder}
        <style jsx>{`
          .inline-edit-display.disabled {
            color: var(--color-text-muted);
          }
        `}</style>
      </span>
    );
  }

  if (isEditing) {
    return (
      <div className={`inline-edit-container ${className}`}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) handleSave();
        }}
      >
        <div className="input-wrapper">
          {prefix && <span className="prefix">{prefix}</span>}
          <input
            ref={inputRef}
            type={type === 'currency' ? 'number' : type}
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            onKeyDown={handleKeyDown}
            aria-label={label ?? placeholder}
            inputMode={type === 'text' ? undefined : 'decimal'}
            placeholder={placeholder}
            min={min}
            max={max}
            step={type === 'currency' ? 'any' : step}
          />
          {suffix && <span className="suffix">{suffix}</span>}
        </div>
        <div className="actions">
          <button
            type="button" aria-label="Save change"
            className="action-btn save"
            onClick={handleSave}
            onMouseDown={(e) => e.preventDefault()}
          >
            <Check size={14} weight="bold" />
          </button>
          <button
            type="button" aria-label="Cancel change"
            className="action-btn cancel"
            onClick={handleCancel}
            onMouseDown={(e) => e.preventDefault()}
          >
            <X size={14} weight="bold" />
          </button>
        </div>

        {preview && editValue.trim() && Number(editValue) >= (min ?? 0) && editValue !== String(value) && (
          <output>{preview(Number(editValue))}</output>
        )}
        <style jsx>{`
          output {
            width: 100%;
            white-space: normal;
            font-size: 14px;
            color: var(--color-detail-strong);
            font-variant-numeric: tabular-nums;
          }
          .inline-edit-container {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            flex-wrap: wrap;
            justify-content: flex-end;
            max-width: 100%;
          }

          .input-wrapper {
            max-width: 100%;
            display: flex;
            align-items: center;
            background: var(--pw-fill-ffffff);
            border: 2px solid var(--color-accent);
            border-radius: var(--radius-md);
            padding: 4px 8px;
            box-shadow: 0 0 0 3px var(--color-accent-bg);
          }

          .prefix, .suffix {
            font-size: 0.875rem;
            color: var(--color-text-secondary);
          }

          input {
            border: none;
            outline: none;
            font-size: 16px;
            min-height: 32px;
            font-weight: inherit;
            color: var(--color-text);
            background: transparent;
            width: 9ch;
            min-width: 0;
            max-width: 200px;
          }

          input[type="number"] {
            text-align: right;
          }

          .actions {
            display: flex;
            gap: 4px;
          }

          .action-btn {
            width: 44px;
            height: 44px;
            display: flex;
            align-items: center;
            justify-content: center;
            border: none;
            border-radius: var(--radius-sm);
            cursor: pointer;
            transition: none;
          }

          .action-btn.save {
            background: var(--color-success);
            color: white;
          }

          @media (hover: hover) and (pointer: fine) {
            .action-btn.save:hover {
              background: var(--color-success-dark, #059669);
            }
          }

          .action-btn.cancel {
            background: var(--color-border-light);
            color: var(--color-text-secondary);
          }

          @media (hover: hover) and (pointer: fine) {
            .action-btn.cancel:hover {
              background: var(--color-error);
              color: white;
            }
          }
        `}</style>
      </div>
    );
  }

  return (
    <button
      type="button"
      aria-label={label ? `Edit ${label}, ${displayValue}` : undefined}
      className={`inline-edit-display ${className}`}
      onClick={() => { setEditValue(String(value)); setIsEditing(true); }}
    >
      {displayValue || <span className="placeholder">{placeholder}</span>}
      <PencilSimple size={14} className="edit-icon" weight="light" />

      <style jsx>{`
        .inline-edit-display {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          cursor: pointer;
          min-height: 44px;
          font: inherit;
          color: inherit;
          border: none;
          background: transparent;
          padding: 4px 8px;
          margin: -4px -8px;
          border-radius: var(--radius-md);
          transition: none;
        }

        @media (hover: hover) and (pointer: fine) {
        @media (hover: hover) and (pointer: fine) {
            .inline-edit-display:hover {
                background: var(--color-background);
          }
        }
        }

        .inline-edit-display :global(.edit-icon) {
          opacity: 0;
          color: var(--color-text-muted);
          transition: none;
        }

        @media (hover: hover) and (pointer: fine) {
        @media (hover: hover) and (pointer: fine) {
            .inline-edit-display:hover :global(.edit-icon) {
                opacity: 1;
          }
        }
        }

        .placeholder {
          color: var(--color-text-muted);
          font-style: italic;
        }
      `}</style>
    </button>
  );
}
