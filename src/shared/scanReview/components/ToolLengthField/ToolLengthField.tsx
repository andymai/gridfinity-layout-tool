import { useEffect, useId, useRef, useState } from 'react';
import { Button, Input } from '@/design-system';
import { useTranslation } from '@/i18n';

interface ToolLengthFieldProps {
  /** The tool's number in the list. */
  readonly index: number;
  /** The tool's long side now, in millimetres, to start from; null while the photo has no scale. */
  readonly currentMm: number | null;
  readonly onSet: (lengthMm: number) => void;
  readonly onCancel: () => void;
  /** A redraw or an upload is under way, so the scale cannot change yet. */
  readonly disabled?: boolean;
}

// The field is text, not a number field, so a decimal comma reaches here instead of being dropped.
const parseMm = (text: string): number =>
  text.trim() === '' ? Number.NaN : Number(text.trim().replace(',', '.'));

/** The length the reader knows for one tool, which sizes every tool in the photo. */
export function ToolLengthField({
  index,
  currentMm,
  onSet,
  onCancel,
  disabled = false,
}: ToolLengthFieldProps) {
  const t = useTranslation();
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const field = useRef<HTMLInputElement | null>(null);
  const [text, setText] = useState(
    currentMm === null ? '' : String(Math.round(currentMm * 10) / 10)
  );
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const mm = parseMm(text);
  const valid = Number.isFinite(mm) && mm > 0;
  const wrong = text !== '' && !valid;
  const set = () => {
    if (valid && !disabled) onSet(mm);
  };

  return (
    <div className="flex w-full flex-col gap-1">
      <label htmlFor={id} className="text-xs font-medium text-content">
        {t('scan.review.lengthLabel', { index })}
      </label>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          ref={field}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          size="sm"
          className="min-w-0 flex-1"
          value={text}
          error={wrong}
          aria-describedby={wrong ? `${errorId} ${hintId}` : hintId}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') set();
          }}
        />
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={!valid || disabled}
          onClick={set}
        >
          {t('scan.review.lengthApply')}
        </Button>
      </div>
      {wrong && (
        <p id={errorId} className="text-xs text-warning">
          {t('scan.review.lengthInvalid')}
        </p>
      )}
      <p id={hintId} className="text-xs text-content-tertiary">
        {t('scan.review.lengthHint')}
      </p>
    </div>
  );
}
