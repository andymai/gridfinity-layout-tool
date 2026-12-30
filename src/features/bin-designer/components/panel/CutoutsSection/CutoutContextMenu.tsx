/**
 * Floating context menu for cutout operations.
 *
 * Renders as an HTML overlay positioned at cursor location with
 * actions like copy, paste, duplicate, delete, etc.
 */

import { useEffect, useCallback, useRef } from 'react';
import { Button } from '@/design-system';
import { ShortcutBadge } from '@/shared/components/ShortcutBadge/ShortcutBadge';
import { useClampedMenuPosition } from '@/shared/hooks/useClampedMenuPosition';

export interface ContextMenuAction {
  readonly label: string;
  readonly onClick: () => void;
  readonly disabled?: boolean;
  readonly danger?: boolean;
  readonly dividerAfter?: boolean;
  readonly shortcut?: {
    readonly keys: string;
    readonly modifier?: boolean;
    readonly shift?: boolean;
  };
}

export interface CutoutContextMenuProps {
  readonly x: number; // CSS pixel X (fixed positioning)
  readonly y: number; // CSS pixel Y (fixed positioning)
  readonly actions: readonly ContextMenuAction[];
  readonly onClose: () => void;
}

export function CutoutContextMenu({ x, y, actions, onClose }: CutoutContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  useClampedMenuPosition({ isOpen: true, x, y, menuRef });

  // Handle Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };

    // In the capture phase, as a quickstart card or a dialog under the menu also
    // takes Escape, on its way up to the window.
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose]);

  const handleActionClick = useCallback(
    (action: ContextMenuAction) => {
      if (!action.disabled) {
        action.onClick();
        onClose();
      }
    },
    [onClose]
  );

  return (
    <>
      {/* Invisible backdrop to catch clicks outside the menu */}
      {}
      <div className="fixed inset-0 z-40" onPointerDown={onClose} />

      {/* Context menu */}
      <div
        ref={menuRef}
        data-testid="cutout-context-menu"
        className="fixed z-50 max-h-[calc(100dvh-16px)] w-max max-w-[calc(100vw-16px)] overflow-y-auto scrollbar-thin rounded-md border border-stroke-subtle bg-surface-elevated shadow-lg py-1 min-w-[140px]"
        style={{ left: x, top: y }}
      >
        {actions.map((action, index) => (
          <div key={index}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              fullWidth
              touchTarget={false}
              className={`justify-between gap-4 rounded-none px-3 py-1.5 ${
                action.disabled
                  ? 'text-content-tertiary'
                  : action.danger
                    ? 'text-red-400 hover:text-red-300 hover:bg-surface-hover'
                    : 'text-content-secondary hover:bg-surface-hover hover:text-content'
              }`}
              onClick={() => handleActionClick(action)}
              disabled={action.disabled}
            >
              <span>{action.label}</span>
              {action.shortcut && (
                <ShortcutBadge
                  keys={action.shortcut.keys}
                  modifier={action.shortcut.modifier}
                  shift={action.shortcut.shift}
                  className="opacity-60"
                />
              )}
            </Button>
            {action.dividerAfter && <div className="border-t border-stroke-subtle my-1" />}
          </div>
        ))}
      </div>
    </>
  );
}
