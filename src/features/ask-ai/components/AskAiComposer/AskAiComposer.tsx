import { forwardRef, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ClipboardEvent, KeyboardEvent, Ref } from 'react';
import type { AskPhoto } from '@/agent/client/session';
import { Button, IconButton, Popover, ProgressBar, Textarea, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { hasEffortLine } from '../../hooks/useEffort';
import { COARSE_TARGET } from '../../utils/coarseTarget';
import { NO_PHOTO_LENGTH } from '../../utils/photoLength';
import type { PhotoLength } from '../../utils/photoLength';
import { AskAiAttachedPhoto } from '../AskAiAttachedPhoto';
import { AskAiGlyph as Glyph } from '../AskAiGlyph';
import { AskAiEffortLine } from '../AskAiEffortLine';
import { AskAiEffortPicker } from '../AskAiEffortPicker';
import type { AskAiEffortLineProps } from '../AskAiEffortLine';
import type { AskAiEffortPickerProps } from '../AskAiEffortPicker';

/** A command that the menu offers while the reader types after a slash. */
export interface ComposerCommand {
  readonly name: string;
  /** The arguments as the menu shows them, for a command that takes any. */
  readonly args?: string;
  readonly description: string;
}

export interface AskAiComposerProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** Sends the field, or the given text, as when Enter picks a command. */
  readonly onSubmit: (text?: string) => void;
  /** An answer streams: Stop takes the place of Send. */
  readonly working: boolean;
  readonly onStop: () => void;
  /** Touch: a one-line field with a round 40 px button, as on a phone. */
  readonly touch?: boolean;
  /** The field's hint, which names the tool on screen. */
  readonly placeholder: string;
  /** How full the chat is, from 0 to 1; null before the first answer. */
  readonly fill?: number | null;
  /** Condenses the earlier messages now, from the meter's popover. */
  readonly onCompact?: () => void;
  /** The effort for the next question. Without it, the server has no levels. */
  readonly effort?: AskAiEffortPickerProps & Pick<AskAiEffortLineProps, 'onUseQuick'>;
  /** The commands that match what follows a slash at the start of the field. */
  readonly commands?: readonly ComposerCommand[];
  /** Why the last command did not run. */
  readonly error?: string | null;
  /** The photo for the next question. */
  readonly photo?: AskPhoto | null;
  /** A picked or pasted file is being made ready to send. */
  readonly photoPreparing?: boolean;
  /** Takes a picked or pasted image. Without it, the composer takes no photos. */
  readonly onAttachPhoto?: (file: File) => void;
  readonly onRemovePhoto?: () => void;
  /** The length of the longest tool in the photo, as the reader typed it. */
  readonly photoLength?: PhotoLength;
  readonly photoLengthRef?: Ref<HTMLInputElement>;
  /** Without it, the composer asks for no length. */
  readonly onPhotoLength?: (length: PhotoLength) => void;
}

const ONE_ADDRESS = /^\s*(?:https?|data|blob|file):\S*\s*$/i;

// Past this the chat soon condenses its earlier messages, so the meter warns.
const NEARLY_FULL = 0.8;
// Under this the size of the chat asks nothing of the reader.
const METER_FROM = 0.5;

function ChatMeter({
  fill,
  onCompact,
}: {
  readonly fill: number;
  readonly onCompact?: () => void;
}) {
  const t = useTranslation();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const percent = Math.round(Math.max(0, Math.min(1, fill)) * 100);
  const nearlyFull = fill >= NEARLY_FULL;
  return (
    <div
      className={cn(
        'flex flex-none items-center gap-1.5',
        nearlyFull ? 'text-warning' : 'text-content-tertiary'
      )}
    >
      <ProgressBar
        value={percent}
        label={t('askAi.meter.name')}
        className={cn(
          'h-[3px] w-14 bg-stroke',
          nearlyFull ? '[&>div]:bg-warning' : '[&>div]:bg-content-tertiary'
        )}
      />
      <Button
        ref={anchor}
        type="button"
        variant="ghost"
        size="sm"
        aria-haspopup="dialog"
        aria-expanded={open}
        className="h-auto p-0 text-[11px] leading-4 font-normal text-current hover:bg-transparent hover:text-content-secondary"
        onClick={() => setOpen(!open)}
      >
        {t('askAi.meter.label', { percent: String(percent) })}
      </Button>
      <Popover
        anchorRef={anchor}
        isOpen={open}
        onClose={() => setOpen(false)}
        placement="top-start"
        aria-label={t('askAi.meter.name')}
        className="w-64 p-3"
      >
        <p className="text-xs leading-5 text-content-secondary">{t('askAi.meter.hint')}</p>
        {onCompact && (
          <Button
            variant="secondary"
            size="sm"
            className="mt-2.5 h-8 w-full"
            onClick={() => {
              setOpen(false);
              onCompact();
            }}
          >
            {t('askAi.meter.compact')}
          </Button>
        )}
      </Popover>
    </div>
  );
}

/** The question field with Send inside it, and the line that says answers can be wrong. */
export const AskAiComposer = forwardRef<HTMLTextAreaElement, AskAiComposerProps>(
  function AskAiComposer(
    {
      value,
      onChange,
      onSubmit,
      working,
      onStop,
      touch = false,
      placeholder,
      fill = null,
      onCompact,
      effort,
      commands = [],
      error = null,
      photo = null,
      photoPreparing = false,
      onAttachPhoto,
      onRemovePhoto,
      photoLength = NO_PHOTO_LENGTH,
      photoLengthRef,
      onPhotoLength,
    },
    ref
  ) {
    const t = useTranslation();
    const menuId = useId();
    const errorId = useId();
    const effortLineId = useId();
    const picker = useRef<HTMLInputElement>(null);
    const field = useRef<HTMLTextAreaElement | null>(null);
    const setField = (el: HTMLTextAreaElement | null): void => {
      field.current = el;
      if (typeof ref === 'function') ref(el);
      else if (ref) ref.current = el;
    };
    useLayoutEffect(() => {
      const el = field.current;
      if (!el) return;
      const fit = (): void => {
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight}px`;
      };
      fit();
      if (typeof ResizeObserver === 'undefined') return;
      // A dock that changes width wraps the text again.
      let width = el.clientWidth;
      const observer = new ResizeObserver(() => {
        if (el.clientWidth === width) return;
        width = el.clientWidth;
        fit();
      });
      observer.observe(el);
      return () => observer.disconnect();
    }, [value, touch]);
    const empty = !value.trim();
    const effortLine = effort !== undefined && hasEffortLine(effort) ? effort : null;
    const describedBy = [effortLine && effortLineId, error && errorId].filter(Boolean).join(' ');
    const showMeter = fill !== null && fill >= METER_FROM;
    const [highlight, setHighlight] = useState(0);
    // Escape closes the menu until the reader types again.
    const [closedFor, setClosedFor] = useState<string | null>(null);
    const menuOpen = commands.length > 0 && closedFor !== value;
    const active = menuOpen ? commands[Math.min(highlight, commands.length - 1)] : undefined;
    const activeId = active ? `${menuId}-${active.name}` : undefined;
    useEffect(() => {
      const option = activeId ? document.getElementById(activeId) : null;
      if (option && typeof option.scrollIntoView === 'function') {
        option.scrollIntoView({ block: 'nearest' });
      }
    }, [activeId]);

    function change(next: string): void {
      setHighlight(0);
      onChange(next);
    }

    function pick(command: ComposerCommand, submit: boolean): void {
      const text = `/${command.name}${command.args ? ' ' : ''}`;
      if (submit && !command.args) {
        change('');
        if (!working) onSubmit(text);
        return;
      }
      change(text);
    }

    function onKey(event: KeyboardEvent<HTMLTextAreaElement>): void {
      if (event.nativeEvent.isComposing) return;
      if (menuOpen && active) {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const step = event.key === 'ArrowDown' ? 1 : -1;
          setHighlight((commands.indexOf(active) + step + commands.length) % commands.length);
          return;
        }
        if (event.key === 'Tab' && !event.shiftKey) {
          event.preventDefault();
          pick(active, false);
          return;
        }
        if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault();
          pick(active, true);
          return;
        }
        if (event.key === 'Escape') {
          // The menu takes this Escape, so an overlay or a sheet stays open.
          event.preventDefault();
          event.stopPropagation();
          event.nativeEvent.stopImmediatePropagation();
          setClosedFor(value);
          return;
        }
      }
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        if (!working) onSubmit();
      }
    }

    function onPaste(event: ClipboardEvent<HTMLTextAreaElement>): void {
      const image = Array.from(event.clipboardData.files).find((file) =>
        file.type.startsWith('image/')
      );
      // Copied cells carry a picture of themselves, and their text wins. A copied web image carries its address.
      const text = event.clipboardData.getData('text/plain');
      if (!image || !onAttachPhoto || (text !== '' && !ONE_ADDRESS.test(text))) return;
      event.preventDefault();
      onAttachPhoto(image);
    }

    const photoButton = onAttachPhoto && (
      <>
        <IconButton
          type="button"
          aria-label={t('askAi.photo.add')}
          title={t('askAi.photo.add')}
          touchTarget={touch}
          className={cn(
            'flex-none text-content-secondary',
            COARSE_TARGET,
            touch ? 'h-10 w-10 rounded-full' : 'h-8 w-8 rounded-lg'
          )}
          onClick={() => picker.current?.click()}
        >
          <Glyph
            paths={[
              'M2 5.5h2.5L6 3.5h4l1.5 2H14v7H2z',
              'M10.25 9a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 1 1 4.5 0',
            ]}
            className="h-4 w-4 stroke-[1.6]"
          />
        </IconButton>
        {/* The labelled button above is the control; this field only opens the picker. */}
        <input
          ref={picker}
          type="file"
          accept="image/*"
          hidden
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onAttachPhoto(file);
            event.target.value = '';
          }}
        />
      </>
    );

    return (
      <form
        className={cn('relative flex-none', touch ? 'px-3 pt-2.5 pb-3' : 'px-4 pt-3 pb-3.5')}
        onSubmit={(event) => {
          event.preventDefault();
          if (!working) onSubmit();
        }}
      >
        {menuOpen && (
          <ul
            id={menuId}
            role="listbox"
            aria-label={t('askAi.command.menu')}
            // A short phone sheet has less room above the field than six options take.
            className="absolute right-4 bottom-full left-4 mb-1.5 max-h-[min(19rem,40dvh)] animate-fade-in-up overflow-y-auto overscroll-contain rounded-xl border border-stroke bg-surface-elevated py-1 shadow-[var(--shadow-floating)]"
          >
            {commands.map((command) => (
              // The field keeps the focus and takes the keys; a click picks too.
              // oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- see the note above
              <li
                key={command.name}
                id={`${menuId}-${command.name}`}
                role="option"
                aria-selected={command === active}
                className={cn(
                  'cursor-pointer px-3 py-1.5',
                  command === active ? 'bg-accent-muted' : 'hover:bg-surface-hover'
                )}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(command, true)}
              >
                <div className="flex items-baseline gap-2 text-sm leading-5">
                  <span className="font-mono font-semibold text-content">/{command.name}</span>
                  {command.args && (
                    <span className="min-w-0 truncate font-mono text-xs text-content-tertiary">
                      {command.args}
                    </span>
                  )}
                </div>
                <div className="text-xs leading-4 text-content-secondary">
                  {command.description}
                </div>
              </li>
            ))}
          </ul>
        )}
        {effortLine && (
          <AskAiEffortLine
            {...effortLine}
            id={effortLineId}
            onGetCredits={() => effortLine.onOpenAt('offer')}
            onUseQuick={effortLine.onUseQuick}
          />
        )}
        {(photo !== null || photoPreparing) && (
          <AskAiAttachedPhoto
            photo={photoPreparing ? null : photo}
            length={photoLength}
            onLength={onPhotoLength}
            lengthRef={photoLengthRef}
            onRemove={onRemovePhoto}
          />
        )}
        <div
          data-focus-ring
          className={cn(
            'flex items-end border border-stroke bg-surface focus-within:border-accent',
            touch ? 'gap-2 rounded-[22px] p-1.5' : 'gap-1.5 rounded-xl p-1.5'
          )}
        >
          <Button
            type="button"
            iconOnly
            variant="ghost"
            aria-label={t('askAi.command.menu')}
            title={t('askAi.command.menu')}
            touchTarget={touch}
            // The slash replaces the field, so it must not take a question that the reader typed.
            disabled={!empty && !value.trimStart().startsWith('/')}
            className={cn(
              'flex-none p-0 font-mono text-content-secondary',
              COARSE_TARGET,
              touch ? 'h-10 w-10 rounded-full text-base' : 'h-8 w-8 rounded-lg text-sm'
            )}
            onClick={() => {
              change('/');
              setClosedFor(null);
              field.current?.focus();
            }}
          >
            /
          </Button>
          {photoButton}
          <Textarea
            ref={setField}
            value={value}
            rows={1}
            resize="none"
            placeholder={placeholder}
            aria-label={t('askAi.question')}
            aria-autocomplete="list"
            aria-controls={menuOpen ? menuId : undefined}
            aria-activedescendant={activeId}
            aria-describedby={describedBy || undefined}
            className={cn(
              'min-h-0 flex-1 rounded-none border-0 bg-transparent px-0 hover:border-transparent',
              touch
                ? 'max-h-[128px] py-[9px] text-base leading-[22px]'
                : 'max-h-[132px] py-1.5 text-sm leading-5 pointer-coarse:py-3'
            )}
            onChange={(event) => change(event.target.value)}
            onKeyDown={onKey}
            onPaste={onPaste}
          />
          {working ? (
            <Button
              type="button"
              iconOnly
              aria-label={t('askAi.stop')}
              title={t('askAi.stop')}
              variant="secondary"
              touchTarget={touch}
              className={cn(
                'flex-none p-0',
                COARSE_TARGET,
                touch ? 'h-10 w-10 rounded-full' : 'h-8 w-8 rounded-lg'
              )}
              onClick={onStop}
            >
              <svg viewBox="0 0 16 16" className="h-3 w-3" fill="currentColor" aria-hidden="true">
                <rect x="3" y="3" width="10" height="10" rx="2" />
              </svg>
            </Button>
          ) : (
            <Button
              iconOnly
              type="submit"
              aria-label={t('askAi.send')}
              title={t('askAi.send')}
              variant={empty ? 'secondary' : 'primary'}
              disabled={empty || photoPreparing}
              touchTarget={touch}
              className={cn(
                'flex-none border-0 p-0',
                COARSE_TARGET,
                touch ? 'h-10 w-10 rounded-full' : 'h-8 w-8 rounded-lg',
                empty && 'bg-surface-elevated text-content-disabled'
              )}
            >
              <svg
                viewBox="0 0 16 16"
                className={touch ? 'h-[17px] w-[17px]' : 'h-[15px] w-[15px]'}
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
          )}
        </div>
        {error && (
          <p id={errorId} role="alert" className="mt-2 px-0.5 text-xs text-warning">
            {error}
          </p>
        )}
        <div
          className={cn(
            'mt-2 space-y-1 leading-4 text-content-tertiary',
            touch ? 'px-1 text-xs' : 'px-0.5 text-[11px]'
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 empty:hidden">
            {effort && <AskAiEffortPicker {...effort} />}
            {showMeter && <ChatMeter fill={fill} onCompact={onCompact} />}
          </div>
          <p className="text-balance">{t('askAi.fine')}</p>
        </div>
      </form>
    );
  }
);
