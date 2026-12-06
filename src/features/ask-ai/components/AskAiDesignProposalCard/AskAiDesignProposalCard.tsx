import { useEffect, useRef } from 'react';
import type { PreparedCall } from '@/agent/client/session';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { AskAiDesignChanges } from '../AskAiDesignChanges';

interface AskAiDesignProposalCardProps {
  readonly name: string;
  readonly summary: string;
  /** The changes on the open design, or null while the design opens. */
  readonly call: PreparedCall | null;
  /** The design is not on this device, so nothing can show. */
  readonly missing: boolean;
  /** Why the designer did not take the changes on Apply. */
  readonly refusal: string | null;
  readonly busy: boolean;
  readonly onApply: () => void;
  readonly onClose: () => void;
}

const FIRST_CONTROL = 'main button:not([disabled]), main input:not([disabled])';

const reasonOf = (settled: unknown): string | null => {
  const reason = (settled as { reason?: unknown } | undefined)?.reason;
  return typeof reason === 'string' ? reason : null;
};

/**
 * A proposal from an assistant for a bin design, on a card over the bin
 * designer. It is no modal dialog, because the designer's canvas shows the
 * design as the changes make it.
 */
export function AskAiDesignProposalCard({
  name,
  summary,
  call,
  missing,
  refusal,
  busy,
  onApply,
  onClose,
}: AskAiDesignProposalCardProps) {
  const t = useTranslation();
  const title = t('askAi.proposal.designTitle', { name });
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    const before = document.activeElement;
    card.current?.focus();
    return () => {
      // The inbox that opened the review is closed by now, so the designer's first control is next.
      const back =
        before instanceof HTMLElement && before !== document.body && before.isConnected
          ? before
          : document.querySelector<HTMLElement>(FIRST_CONTROL);
      back?.focus();
    };
  }, []);
  const refused = refusal ?? (call === null ? null : reasonOf(call.settled));
  const ready = call !== null && call.data !== null && refused === null;
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape closes the card, as it closes a design-system dialog
    <section
      ref={card}
      role="dialog"
      aria-label={title}
      data-ask-ai
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || busy) return;
        event.stopPropagation();
        onClose();
      }}
      className="fixed bottom-4 left-1/2 z-50 flex max-h-[70vh] w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 flex-col rounded-lg border outline-none border-stroke-subtle bg-surface shadow-[var(--shadow-floating)]"
    >
      <div className="space-y-1 px-3.5 py-3">
        <h2 className="text-sm font-semibold text-content">{title}</h2>
        <p className="break-words text-sm text-content-secondary">{summary}</p>
      </div>
      <div className="min-h-0 overflow-y-auto">
        {missing ? (
          <p className="px-3.5 pb-3 text-xs text-content-secondary">
            {t('askAi.proposal.noDesign')}
          </p>
        ) : call === null ? (
          <p className="px-3.5 pb-3 text-xs text-content-tertiary" role="status">
            {t('askAi.proposal.opening')}
          </p>
        ) : refused !== null ? (
          <p className="px-3.5 pb-3 text-xs text-warning" role="status">
            {t('askAi.proposal.designRefused', { reason: refused })}
          </p>
        ) : (
          <AskAiDesignChanges call={call} previewing />
        )}
      </div>
      <div className="flex justify-end gap-2 border-t border-stroke-subtle px-3.5 py-2.5">
        {ready ? (
          <>
            <Button variant="secondary" disabled={busy} onClick={onClose}>
              {t('askAi.change.dontApply')}
            </Button>
            <Button variant="primary" disabled={busy} onClick={onApply}>
              {t('askAi.change.apply')}
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={onClose}>
            {t('askAi.handoff.close')}
          </Button>
        )}
      </div>
    </section>
  );
}
