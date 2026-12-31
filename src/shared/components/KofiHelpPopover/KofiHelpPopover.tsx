import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { Button, Popover } from '@/design-system';
import { useTranslation } from '@/i18n';

export interface KofiHelpPopoverProps {
  anchorRef: RefObject<HTMLElement | null>;
  isOpen: boolean;
  onClose: () => void;
  onContinue: () => void;
}

export function KofiHelpPopover({ anchorRef, isOpen, onClose, onContinue }: KofiHelpPopoverProps) {
  const t = useTranslation();
  const continueRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (isOpen) continueRef.current?.focus({ preventScroll: true });
  }, [isOpen]);

  // The focused button unmounts, which would leave the focus on the page body.
  const leave = (then: () => void): void => {
    then();
    anchorRef.current?.focus({ preventScroll: true });
  };

  return (
    <Popover
      anchorRef={anchorRef}
      isOpen={isOpen}
      onClose={() => leave(onClose)}
      placement="bottom-end"
      aria-label={t('header.supportOnKofi')}
      className="w-80 max-w-[calc(100vw-1rem)] p-4"
    >
      <p className="mb-3 text-sm leading-relaxed text-content-secondary">{t('kofiHelp.text')}</p>
      <Button ref={continueRef} variant="primary" fullWidth onClick={() => leave(onContinue)}>
        {t('kofiHelp.continue')}
      </Button>
    </Popover>
  );
}
