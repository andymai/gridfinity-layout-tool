import { useCallback, useEffect, useRef, useState } from 'react';
import type { FocusEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Popover } from '@/design-system/Popover/Popover';
import type { BarForm } from './BarButton';
import { BarButton } from './BarButton';

interface BarMenuProps {
  readonly form: BarForm;
  readonly icon: ReactNode;
  readonly label: string;
  /** Something in it differs from how the page opens. */
  readonly inUse?: boolean;
  /** On a phone it opens from the bottom, over the settings, so that the model stays in view. */
  readonly asSheet: boolean;
  readonly children: ReactNode | ((close: () => void) => ReactNode);
}

const FOCUSABLE = ':is(button, input):not([disabled], [tabindex="-1"])';

export function BarMenu({ form, icon, label, inUse = false, asSheet, children }: BarMenuProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const Shell = asSheet ? Sheet : Card;

  return (
    <>
      <BarButton
        ref={button}
        form={form}
        icon={icon}
        label={label}
        tone={open || inUse ? 'view' : 'off'}
        expanded={open}
        opensDialog
        onClick={() => setOpen((v) => !v)}
      />
      {open && (
        <Shell label={label} button={button} onClose={close}>
          <h2 className="text-xs font-semibold text-content">{label}</h2>
          {typeof children === 'function' ? children(close) : children}
        </Shell>
      )}
    </>
  );
}

interface ShellProps {
  readonly label: string;
  readonly button: React.RefObject<HTMLButtonElement | null>;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

/**
 * Both shells render at the end of the page, where Tab would not find them. So
 * the keyboard moves in when they open, and back to the button when they close.
 */
function Body({ button, onClose, children }: Omit<ShellProps, 'label'>) {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = body.current;
    const opener = button.current;
    el?.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
    return () => {
      const { activeElement } = document;
      if (activeElement === document.body || el?.contains(activeElement)) {
        opener?.focus({ preventScroll: true });
      }
    };
  }, [button]);
  const onBlur = ({ relatedTarget, currentTarget }: FocusEvent): void => {
    if (!relatedTarget || currentTarget.contains(relatedTarget)) return;
    if (relatedTarget !== button.current) onClose();
  };
  return (
    <div ref={body} className="space-y-3" onBlur={onBlur}>
      {children}
    </div>
  );
}

function Card({ label, button, onClose, children }: ShellProps) {
  return (
    <Popover
      anchorRef={button}
      isOpen
      onClose={onClose}
      placement="bottom-end"
      offset={10}
      aria-label={label}
      className="max-h-[calc(100dvh-7rem)] w-64 overflow-y-auto p-3"
    >
      <Body button={button} onClose={onClose}>
        {children}
      </Body>
    </Popover>
  );
}

function Sheet({ label, button, onClose, children }: ShellProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-50">
      {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- Escape closes it for the keyboard */}
      <div className="absolute inset-0" data-testid="sheet-backdrop" onClick={onClose} />
      <div
        role="dialog"
        aria-label={label}
        className="absolute inset-x-0 bottom-0 max-h-[60vh] overflow-y-auto rounded-t-2xl border-t border-stroke-subtle bg-surface-elevated p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-xl"
      >
        <Body button={button} onClose={onClose}>
          {children}
        </Body>
      </div>
    </div>,
    document.body
  );
}
