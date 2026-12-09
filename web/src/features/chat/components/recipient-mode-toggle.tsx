import type { KeyboardEvent } from 'react';
import { cn } from '../../../lib/utils';
import { RECIPIENT_MODE_TOGGLE_COPY } from './recipient-mode-toggle.copy';
import type {
  RecipientMode,
  RecipientModeToggleProps,
} from './recipient-mode-toggle.types';

export type {
  RecipientMode,
  RecipientModeToggleProps,
} from './recipient-mode-toggle.types';

const OPTIONS: { value: RecipientMode; label: string }[] = [
  { value: 'direct', label: RECIPIENT_MODE_TOGGLE_COPY.direct },
  { value: 'all', label: RECIPIENT_MODE_TOGGLE_COPY.all },
];

export function RecipientModeToggle({
  value,
  onChange,
  disabled = false,
}: RecipientModeToggleProps) {
  function select(mode: RecipientMode) {
    if (!disabled && mode !== value) onChange(mode);
  }

  function handleKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    mode: RecipientMode,
  ) {
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        event.preventDefault();
        if (disabled) return;
        const nextMode = mode === 'direct' ? 'all' : 'direct';
        event.currentTarget.parentElement
          ?.querySelector<HTMLButtonElement>(`[data-mode="${nextMode}"]`)
          ?.focus();
        select(nextMode);
        break;
      }
      case ' ':
      case 'Enter':
        event.preventDefault();
        select(mode);
        break;
      default:
        break;
    }
  }

  return (
    <div
      role="radiogroup"
      aria-label={RECIPIENT_MODE_TOGGLE_COPY.groupLabel}
      className="inline-flex gap-1 rounded-full border border-[#0077B5]/30 p-1"
    >
      {OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          data-mode={option.value}
          tabIndex={value === option.value ? 0 : -1}
          disabled={disabled}
          onClick={() => select(option.value)}
          onKeyDown={(event) => handleKeyDown(event, option.value)}
          className={cn(
            'rounded-full px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0077B5] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
            value === option.value
              ? 'bg-[#0077B5] text-white'
              : 'text-[#0077B5] hover:bg-[#0077B5]/10',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
