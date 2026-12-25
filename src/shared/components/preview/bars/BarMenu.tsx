import { forwardRef, useCallback, useEffect, useRef, useState } from 'react';
import type { FocusEvent, ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Popover } from '@/design-system/Popover/Popover';
import type { BarForm } from './BarButton';
import { BarButton } from './BarButton';

interface MenuButtonProps {
  readonly form: BarForm;
  readonly icon: ReactNode;
  readonly label: string;
  readonly open: boolean;
  /** Something in it differs from how the page opens. */
  readonly inUse?: boolean;
  readonly onToggle: () => void;
}

interface MenuPanelProps {
  readonly label: string;
  readonly button: RefObject<HTMLButtonElement | null>;
  /** On a phone it opens from the bottom, over the settings, so that the model stays in view. */
  readonly asSheet: boolean;
  readonly onClose: () => void;
  readonly children: ReactNode | ((close: () => void) => ReactNode);
}

type BarMenuProps = Omit<MenuButtonProps, 'open' | 'onToggle'> &
  Pick<MenuPanelProps, 'asSheet' | 'children'>;

const FOCUSABLE = ':is(button, input):not([disabled], [tabindex="-1"])';

/** Apart from its panel, so that it can change places while the panel is open. */
export const MenuButton = forwardRef<HTMLButtonElement, MenuButtonProps>(
  ({ open, inUse = false, onToggle, ...button }, ref) => (
    <BarButton
      ref={ref}
      {...button}
      tone={open || inUse ? 'view' : 'off'}
      expanded={open}
      opensDialog
      onClick={onToggle}
    />
  )
);
MenuButton.displayName = 'MenuButton';

export function MenuPanel({ label, button, asSheet, onClose, children }: MenuPanelProps) {
  const Shell = asSheet ? Sheet : Card;
  return (
    <Shell label={label} button={button} onClose={onClose}>
      <h2 className="text-xs font-semibold text-content">{label}</h2>
      {typeof children === 'function' ? children(onClose) : children}
    </Shell>
  );
}

export function BarMenu({ asSheet, children, ...button }: BarMenuProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <MenuButton ref={ref} {...button} open={open} onToggle={() => setOpen((v) => !v)} />
      {open && (
        <MenuPanel label={button.label} button={ref} asSheet={asSheet} onClose={close}>
          {children}
        </MenuPanel>
      )}
    </>
  );
}

interface ShellProps {
  readonly label: string;
  readonly button: RefObject<HTMLButtonElement | null>;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

/**
 * Both shells render at the end of the page, where Tab would not find them. So
 * the keyboard moves in when they open, and back to the button when they close.
 */
function Body({
  button,
  onClose,
  atRight = false,
  children,
}: Omit<ShellProps, 'label'> & {
  /** Other controls over the view stay clear of it. */
  readonly atRight?: boolean;
}) {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = body.current;
    // Read late: the button can change places while this is open.
    const refocus = (): void => button.current?.focus({ preventScroll: true });
    el?.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
    return () => {
      const { activeElement } = document;
      if (activeElement === document.body || el?.contains(activeElement)) {
        refocus();
      }
    };
  }, [button]);
  const onBlur = ({ relatedTarget, currentTarget }: FocusEvent): void => {
    if (!relatedTarget || currentTarget.contains(relatedTarget)) return;
    if (relatedTarget !== button.current) onClose();
  };
  return (
    <div
      ref={body}
      data-chrome="quiet"
      data-at-right={atRight ? '' : undefined}
      className="space-y-3"
      onBlur={onBlur}
    >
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
      className="max-h-[calc(100dvh-8rem)] w-64 overflow-y-auto p-3"
    >
      <Body button={button} onClose={onClose} atRight>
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
