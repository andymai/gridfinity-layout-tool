import { useId } from 'react';
import type { Ref } from 'react';
import type { AskPhoto } from '@/agent/client/session';
import { IconButton, Input, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { photoLengthIn, photoLengthProblem } from '../../utils/photoLength';
import type { PhotoLength } from '../../utils/photoLength';
import { AskAiGlyph as Glyph } from '../AskAiGlyph';

export interface AskAiAttachedPhotoProps {
  /** Null while a picked file is being made ready. */
  readonly photo: AskPhoto | null;
  /** The length of the longest tool. */
  readonly length: PhotoLength;
  /** Without it, the photo needs no length, as the photo of a scan. */
  readonly onLength?: (length: PhotoLength) => void;
  readonly lengthRef?: Ref<HTMLInputElement>;
  readonly onRemove?: () => void;
}

export function AskAiAttachedPhoto({
  photo,
  length,
  onLength,
  lengthRef,
  onRemove,
}: AskAiAttachedPhotoProps) {
  const t = useTranslation();
  const lengthId = useId();
  const noteId = useId();
  const measure = useMeasureUnit();
  const shown = photoLengthIn(length, measure.unit);
  const problem = photoLengthProblem(shown, measure.symbol, t);
  return (
    <div className="mb-2 animate-fade-in rounded-xl border border-stroke-subtle bg-surface p-1.5 pr-2 text-xs text-content-secondary">
      <div className="flex items-center gap-2.5">
        {photo !== null ? (
          <img
            src={`data:image/jpeg;base64,${photo.data}`}
            alt={t('askAi.photo.alt')}
            draggable={false}
            className="h-10 w-10 flex-none rounded-lg object-cover"
          />
        ) : (
          <span
            aria-hidden="true"
            className="h-10 w-10 flex-none animate-pulse rounded-lg bg-surface-elevated motion-reduce:animate-none"
          />
        )}
        <span className="min-w-0 flex-1 truncate">
          {photo !== null
            ? t('askAi.photo.size', { width: String(photo.width), height: String(photo.height) })
            : t('askAi.photo.preparing')}
        </span>
        {onRemove && (
          <IconButton
            type="button"
            size="sm"
            aria-label={t('askAi.photo.remove')}
            title={t('askAi.photo.remove')}
            className="h-7 w-7 flex-none text-content-tertiary"
            onClick={onRemove}
          >
            <Glyph paths={['M4.5 4.5l7 7M11.5 4.5l-7 7']} className="h-3.5 w-3.5" />
          </IconButton>
        )}
      </div>
      {photo !== null && onLength && (
        <div className="mt-1.5 pl-0.5">
          <div className="flex items-center gap-2.5">
            <label htmlFor={lengthId} className="min-w-0 flex-1">
              {measure.withUnit(t('askAi.photo.length'))}
            </label>
            <Input
              id={lengthId}
              ref={lengthRef}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              size="sm"
              className="w-24 flex-none"
              placeholder={t('askAi.photo.lengthOptional')}
              value={shown.text}
              error={problem !== null}
              aria-describedby={noteId}
              onChange={(event) => onLength({ text: event.target.value, unit: measure.unit })}
            />
          </div>
          <p
            id={noteId}
            className={cn(
              'mt-1 text-balance',
              problem === null ? 'text-content-tertiary' : 'text-warning'
            )}
          >
            {problem ?? t('askAi.photo.scaleHint')}
          </p>
        </div>
      )}
    </div>
  );
}
