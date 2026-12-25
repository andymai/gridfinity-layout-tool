import { useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { Button, Textarea } from '@/design-system';
import { cn } from '@/design-system/cn';
import { useTranslation } from '@/i18n';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { useResponsive } from '@/shared/hooks/useResponsive';

interface PartAskProps {
  readonly maxLength: number;
  readonly onSend: (words: string) => void;
  readonly onClose: () => void;
}

/** A question about the selected part, typed beside it. The answer comes in Ask AI. */
export function PartAsk({ maxLength, onSend, onClose }: PartAskProps) {
  const t = useTranslation();
  const { isTouchDevice: touch } = useResponsive();
  const words = useAskAiEntry((s) => s.begun);
  const field = useRef<HTMLTextAreaElement>(null);
  const isEmpty = words.trim() === '';
  useLayoutEffect(() => field.current?.focus(), []);

  const send = (): void => {
    if (isEmpty) return;
    useAskAiEntry.setState({ begun: '' });
    onSend(words.trim());
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
      data-focus-ring
      className="mt-1 flex w-[290px] max-w-full items-end gap-1 rounded-md border border-stroke bg-surface p-1 focus-within:border-accent"
    >
      <Textarea
        ref={field}
        value={words}
        rows={2}
        maxLength={maxLength}
        resize="none"
        placeholder={t('previewBar.askPlaceholder')}
        aria-label={t('askAi.question')}
        className={cn(
          'min-h-0 flex-1 rounded-none border-0 bg-transparent px-1 py-0.5 hover:border-transparent',
          // A phone zooms in on a field with smaller text.
          touch ? 'text-base leading-[22px]' : 'text-sm leading-5'
        )}
        onChange={(event) => useAskAiEntry.setState({ begun: event.target.value })}
        onKeyDown={onKey}
      />
      <Button
        iconOnly
        type="submit"
        aria-label={t('askAi.send')}
        title={t('askAi.send')}
        variant={isEmpty ? 'secondary' : 'primary'}
        disabled={isEmpty}
        touchTarget={touch}
        className={cn(
          'flex-none border-0 p-0',
          touch ? 'h-11 w-11 rounded-full' : 'h-7 w-7 rounded-md',
          isEmpty && 'bg-surface-elevated text-content-disabled'
        )}
      >
        <svg
          viewBox="0 0 16 16"
          className="h-[15px] w-[15px]"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M8 13V3M4 7l4-4 4 4" />
        </svg>
      </Button>
    </form>
  );
}
