import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useCallback,
  createContext,
  useContext,
  type ReactNode,
  type KeyboardEvent as ReactKeyboardEvent,
  type FocusEvent as ReactFocusEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../cn';
import { focusRing } from '../variants';

interface MenuContextValue {
  onClose: () => void;
  registerItem: (element: HTMLElement) => () => void;
}

const MenuContext = createContext<MenuContextValue | null>(null);

function useMenuContext() {
  const context = useContext(MenuContext);
  if (!context) {
    throw new Error('Menu compound components must be used within Menu.Root');
  }
  return context;
}
// Above modal dialogs (z-50), so a menu opened inside one also catches the
// click that dismisses it; below the command palette.
const overlayVariants = cva(['fixed inset-0 z-[60]', 'bg-overlay-light']);

const contentVariants = cva([
  'fixed z-[61]',
  'min-w-[180px]',
  // The placement effect keeps an 8px margin on each side; a taller menu, such
  // as a phone's header menu in landscape, scrolls inside that.
  'max-h-[calc(100dvh-1rem)] overflow-y-auto',
  'bg-surface-elevated',
  'border border-stroke-subtle',
  'rounded-xl',
  'shadow-xl',
  'py-1',
  'animate-fade-in',
  'origin-top-left',
  ...focusRing,
]);

const itemVariants = cva(
  [
    // A button that is a flex container still shrinks to its label.
    'flex w-full items-center gap-3',
    'px-4 py-3',
    'text-sm',
    'cursor-pointer',
    'outline-none',
    // Colors only: the menu stays visibility:hidden until placed, and an item
    // transitioning visibility stays hidden a moment longer, too long to focus.
    'transition-colors duration-(--motion-fast) ease-(--ease-out-quart)',
  ],
  {
    variants: {
      variant: {
        default: ['text-content', 'hover:bg-surface-hover', 'focus-visible:bg-surface-hover'],
        danger: ['text-error', 'hover:bg-surface-hover', 'focus-visible:bg-surface-hover'],
      },
      disabled: {
        true: 'opacity-50 cursor-not-allowed pointer-events-none',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

const dividerVariants = cva(['h-px', 'bg-stroke-subtle', 'my-1', 'mx-2']);

export interface MenuRootProps {
  /**
   * Whether the menu is open.
   */
  open: boolean;

  /**
   * Called when the menu should close.
   */
  onClose: () => void;

  /**
   * Position for the menu.
   */
  position: { x: number; y: number };

  /**
   * Which edge of the menu `position.x` refers to. Use 'end' for a trigger
   * near the right edge of the window, where a left-aligned menu grows away
   * from its own button and reads as belonging to whatever it lands on.
   *
   * @default 'start'
   */
  align?: 'start' | 'end';

  /**
   * Menu items. Use Menu.Item and Menu.Divider.
   */
  children: ReactNode;

  /**
   * Additional classes for the menu container.
   */
  className?: string;
}

/**
 * Context menu with keyboard navigation.
 *
 * Use compound components for structure:
 * - Menu.Root: Container with positioning and keyboard handling
 * - Menu.Item: Individual menu items
 * - Menu.Divider: Visual separator
 *
 * @example
 * const [menuState, setMenuState] = useState<{ open: boolean; position: Position }>({
 *   open: false,
 *   position: { x: 0, y: 0 },
 * });
 *
 * const handleContextMenu = (e: React.MouseEvent) => {
 *   e.preventDefault();
 *   setMenuState({ open: true, position: { x: e.clientX, y: e.clientY } });
 * };
 *
 * <div onContextMenu={handleContextMenu}>
 *   Right-click me
 * </div>
 *
 * <Menu.Root
 *   open={menuState.open}
 *   onClose={() => setMenuState(s => ({ ...s, open: false }))}
 *   position={menuState.position}
 * >
 *   <Menu.Item icon={<EditIcon />} onClick={handleEdit}>
 *     Edit
 *   </Menu.Item>
 *   <Menu.Item icon={<CopyIcon />} onClick={handleCopy}>
 *     Duplicate
 *   </Menu.Item>
 *   <Menu.Divider />
 *   <Menu.Item icon={<TrashIcon />} variant="danger" onClick={handleDelete}>
 *     Delete
 *   </Menu.Item>
 * </Menu.Root>
 */
function MenuRoot({
  open,
  onClose,
  position,
  align = 'start',
  children,
  className,
}: MenuRootProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const itemsRef = useRef<HTMLElement[]>([]);
  // Use ref for focusedIndex - it only tracks position for keyboard nav calculations
  // and doesn't need to trigger re-renders (actual focus is managed imperatively)
  const focusedIndexRef = useRef(-1);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  // Register menu items for keyboard navigation
  const registerItem = useCallback((element: HTMLElement) => {
    itemsRef.current.push(element);
    return () => {
      itemsRef.current = itemsRef.current.filter((item) => item !== element);
    };
  }, []);

  // Reset keyboard position when the menu opens; on close, return focus.
  useEffect(() => {
    if (open) {
      focusedIndexRef.current = 0;
    } else {
      focusedIndexRef.current = -1;
      itemsRef.current = [];
      // Closing removes the focused item. Hand focus back to what opened the
      // menu, unless an item's action already moved it (a dialog it opened).
      const opener = returnFocusRef.current;
      returnFocusRef.current = null;
      const lost = document.activeElement === null || document.activeElement === document.body;
      if (opener?.isConnected && lost) opener.focus();
    }
  }, [open]);

  // Adjust position imperatively (no state needed, no extra renders)
  useLayoutEffect(() => {
    if (!open) return;

    const menu = menuRef.current;
    if (!menu) return;

    const rect = menu.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    let x = align === 'end' ? position.x - rect.width : position.x;
    let y = position.y;

    // Adjust horizontal position
    if (x + rect.width > viewportWidth - 8) {
      x = viewportWidth - rect.width - 8;
    }
    if (x < 8) x = 8;

    // Adjust vertical position
    if (y + rect.height > viewportHeight - 8) {
      y = viewportHeight - rect.height - 8;
    }
    if (y < 8) y = 8;

    // Apply directly to DOM (no re-render needed)
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;
    menu.style.visibility = 'visible';
  }, [open, position, align]);

  // Runs after the menu is made visible, which focus needs. Items register from
  // a callback ref a render later, so the first one is found in the DOM. Focus
  // moves here, synchronously, rather than in a later frame.
  useLayoutEffect(() => {
    if (!open) return;
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    menuRef.current
      ?.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')
      ?.focus();
  }, [open]);

  const handleKeyDown = useCallback(
    (e: ReactKeyboardEvent) => {
      const items = itemsRef.current;
      if (items.length === 0) return;

      switch (e.key) {
        case 'ArrowDown': {
          e.preventDefault();
          const currentIndex = focusedIndexRef.current;
          const nextIndex = currentIndex < items.length - 1 ? currentIndex + 1 : 0;
          focusedIndexRef.current = nextIndex;
          items[nextIndex]?.focus();
          break;
        }
        case 'ArrowUp': {
          e.preventDefault();
          const currentIndex = focusedIndexRef.current;
          const prevIndex = currentIndex > 0 ? currentIndex - 1 : items.length - 1;
          focusedIndexRef.current = prevIndex;
          items[prevIndex]?.focus();
          break;
        }
        case 'Home': {
          e.preventDefault();
          focusedIndexRef.current = 0;
          items[0]?.focus();
          break;
        }
        case 'End': {
          e.preventDefault();
          const lastIndex = items.length - 1;
          focusedIndexRef.current = lastIndex;
          items[lastIndex]?.focus();
          break;
        }
        // The menu is portalled out of any dialog it opened from, so a Tab would
        // leave that dialog's focus trap; it closes the menu and focus returns.
        case 'Escape':
        case 'Tab': {
          e.preventDefault();
          onClose();
          break;
        }
      }
    },
    [onClose]
  );

  // Close on click outside
  const handleOverlayClick = useCallback(() => {
    onClose();
  }, [onClose]);

  // Anything that takes focus away (the command palette, a dialog) closes the
  // menu, which stacks above dialogs and would otherwise sit over the new one.
  // A blur to nowhere is ignored: Safari does not focus a clicked button, so
  // clicking an item blurs the menu before the click lands.
  const handleBlur = useCallback(
    (e: ReactFocusEvent<HTMLDivElement>) => {
      const next = e.relatedTarget;
      if (next instanceof Node && !e.currentTarget.contains(next)) onClose();
    },
    [onClose]
  );

  if (!open) return null;

  return createPortal(
    <MenuContext.Provider value={{ onClose, registerItem }}>
      {/* Light overlay backdrop to catch clicks outside */}
      <div className={overlayVariants()} onClick={handleOverlayClick} aria-hidden="true" />

      {/* Menu content */}
      <div
        ref={menuRef}
        role="menu"
        tabIndex={-1}
        aria-orientation="vertical"
        className={cn(contentVariants(), className)}
        style={{
          left: position.x,
          top: position.y,
          // Hidden until the layout effect has measured and placed it: an
          // 'end'-aligned menu cannot know its own width before mount.
          visibility: 'hidden',
        }}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
      >
        {children}
      </div>
    </MenuContext.Provider>,
    document.body
  );
}

// Menu Item

type ItemVariantProps = VariantProps<typeof itemVariants>;

export interface MenuItemProps extends Omit<ItemVariantProps, 'disabled'> {
  /**
   * Item click handler.
   */
  onClick?: () => void;

  /**
   * Icon to display before the label.
   */
  icon?: ReactNode;

  /**
   * Item label.
   */
  children: ReactNode;

  /**
   * Whether the item is disabled.
   */
  disabled?: boolean;

  /**
   * Keyboard shortcut hint (displayed on the right).
   */
  shortcut?: string;

  /**
   * Render the item as an external link. Middle-click, "open in new tab" and
   * "copy link address" all stop working once a link becomes a button, so an
   * item that navigates somewhere must stay an anchor.
   */
  href?: string;

  /**
   * Accessible name when the visible label is not descriptive on its own.
   */
  'aria-label'?: string;

  /**
   * Native title attribute (hover hint).
   */
  title?: string;
}

function MenuItem({
  onClick,
  icon,
  children,
  variant = 'default',
  disabled = false,
  shortcut,
  href,
  'aria-label': ariaLabel,
  title,
}: MenuItemProps) {
  const { onClose, registerItem } = useMenuContext();
  // A callback ref rather than useRef: the item is a <button> or an <a>
  // depending on `href`, and a single typed ref object cannot serve both.
  const [itemElement, setItemElement] = useState<HTMLElement | null>(null);

  // Register for keyboard navigation
  useEffect(() => {
    if (!itemElement || disabled) return;
    return registerItem(itemElement);
  }, [registerItem, disabled, itemElement]);

  // `disabled` on an anchor is advisory, so the navigation has to be stopped
  // here rather than left to the attribute.
  const handleClick = (event: ReactMouseEvent) => {
    if (disabled) {
      event.preventDefault();
      return;
    }
    onClick?.();
    onClose();
  };

  const body = (
    <>
      {icon && (
        <span className="w-5 h-5 flex-shrink-0" aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="flex-1 text-left">{children}</span>
      {shortcut && (
        <span className="text-xs text-content-tertiary ml-4" aria-hidden="true">
          {shortcut}
        </span>
      )}
    </>
  );

  if (href !== undefined) {
    return (
      <a
        ref={setItemElement}
        role="menuitem"
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || undefined}
        aria-label={ariaLabel}
        title={title}
        className={cn(itemVariants({ variant, disabled }))}
        onClick={handleClick}
      >
        {body}
      </a>
    );
  }

  return (
    <button
      ref={setItemElement}
      type="button"
      role="menuitem"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || undefined}
      aria-label={ariaLabel}
      title={title}
      disabled={disabled}
      className={cn(itemVariants({ variant, disabled }))}
      onClick={handleClick}
    >
      {body}
    </button>
  );
}

function MenuDivider() {
  return <div role="separator" className={dividerVariants()} aria-hidden="true" />;
}

// Compound Component Export

export const Menu = {
  Root: MenuRoot,
  Item: MenuItem,
  Divider: MenuDivider,
};

export type { MenuRootProps as MenuProps };
