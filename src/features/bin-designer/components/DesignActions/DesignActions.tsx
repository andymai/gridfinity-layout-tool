import { createPortal } from 'react-dom';
import { useTranslation } from '@/i18n';
import { useAnchoredMenu } from '@/shared/hooks/useAnchoredMenu';
import { Button, IconButton } from '@/design-system';
import { useTwoClickDelete } from '@/shared/components';
import { useDesignPreviewActive } from '../../store/designPreview';
import type { SavedDesign } from '../../types';
import { CopySettingsIcon } from '../CopySettingsMenu';

interface DesignActionsProps {
  design: SavedDesign;
  isActive: boolean;
  onLoad: () => void;
  /** Absent for kinds that cannot stand on the layout grid (tool racks). */
  onPlaceInLayout?: () => void;
  onDownloadJSON?: () => void;
  onRename: () => void;
  onEditTags: () => void;
  onDuplicate: () => void;
  /** Absent for a design that cannot have variants (no params, or already one). */
  onCreateVariant?: () => void;
  /** Absent for a design with no bin settings. */
  onCopySettings?: () => void;
  /** Only for the open bin, and not for a variant. */
  onReset?: () => void;
  onDelete: () => void;
}

/**
 * Action buttons for a design list/grid item.
 * Shows overflow menu with Load, Rename, Duplicate, Delete actions.
 */
export function DesignActions({
  design,
  isActive,
  onLoad,
  onPlaceInLayout,
  onDownloadJSON,
  onRename,
  onEditTags,
  onDuplicate,
  onCreateVariant,
  onCopySettings,
  onReset,
  onDelete,
}: DesignActionsProps) {
  const t = useTranslation();
  const previewActive = useDesignPreviewActive();
  const {
    isOpen: isMenuOpen,
    menuStyle,
    menuButtonRef,
    menuRef,
    toggle: handleMenuToggle,
    close: closeMenu,
    withClose: handleAction,
    onMenuKeyDown,
  } = useAnchoredMenu({ onClose: () => resetDelete() });

  const {
    isConfirming: isConfirmingDelete,
    handleClick: handleDeleteClick,
    reset: resetDelete,
  } = useTwoClickDelete(() => {
    menuButtonRef.current?.focus();
    onDelete();
    closeMenu();
  });

  const handleDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    handleDeleteClick();
  };

  return (
    <div className="relative" role="presentation" onClick={(e) => e.stopPropagation()}>
      <IconButton
        ref={menuButtonRef}
        size="sm"
        touchTarget={false}
        onClick={handleMenuToggle}
        className={`
          h-auto w-auto p-1.5 rounded transition-colors
          ${
            isMenuOpen
              ? 'bg-surface text-content'
              : 'text-content-tertiary hover:text-content hover:bg-surface'
          }
        `}
        aria-label={t('binDesigner.moreActionsForDesign', { name: design.name })}
        aria-expanded={isMenuOpen}
        aria-haspopup="menu"
      >
        <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z" />
        </svg>
      </IconButton>

      {isMenuOpen &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            tabIndex={-1}
            onKeyDown={onMenuKeyDown}
            style={menuStyle}
            className="w-40 bg-surface-elevated border border-stroke rounded-lg shadow-lg py-1 z-50"
          >
            {/* Load (only if not active) */}
            {!isActive && (
              <Button
                variant="ghost"
                fullWidth
                role="menuitem"
                onClick={handleAction(onLoad)}
                className="w-full px-3 py-2.5 justify-start text-left text-sm text-content hover:bg-surface flex items-center gap-2"
              >
                <svg
                  className="w-4 h-4 text-content-secondary"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
                  />
                </svg>
                {t('binDesigner.load')}
              </Button>
            )}

            {/* Place in layout */}
            {onPlaceInLayout && (
              <Button
                variant="ghost"
                fullWidth
                role="menuitem"
                onClick={handleAction(onPlaceInLayout)}
                className="w-full px-3 py-2.5 justify-start text-left text-sm text-content hover:bg-surface flex items-center gap-2"
              >
                <svg
                  className="w-4 h-4 text-content-secondary"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 5a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM14 5a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1V5zM4 15a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H5a1 1 0 01-1-1v-4zM14 17h6m-3-3v6"
                  />
                </svg>
                {t('binDesigner.placeInLayout.action')}
              </Button>
            )}

            {/* Download JSON */}
            {onDownloadJSON && (
              <Button
                variant="ghost"
                fullWidth
                role="menuitem"
                onClick={handleAction(onDownloadJSON)}
                className="w-full px-3 py-2.5 justify-start text-left text-sm text-content hover:bg-surface flex items-center gap-2"
              >
                <svg
                  className="w-4 h-4 text-content-secondary"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                  />
                </svg>
                {t('binDesigner.downloadJSON')}
              </Button>
            )}

            {/* Rename */}
            <Button
              variant="ghost"
              fullWidth
              role="menuitem"
              onClick={handleAction(onRename)}
              className="w-full px-3 py-2.5 justify-start text-left text-sm text-content hover:bg-surface flex items-center gap-2"
            >
              <svg
                className="w-4 h-4 text-content-secondary"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                />
              </svg>
              {t('common.rename')}
            </Button>

            {/* Edit tags */}
            <Button
              variant="ghost"
              fullWidth
              role="menuitem"
              onClick={handleAction(onEditTags)}
              className="w-full px-3 py-2.5 justify-start text-left text-sm text-content hover:bg-surface flex items-center gap-2"
            >
              <svg
                className="w-4 h-4 text-content-secondary"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M7 7h.01M7 3h5a1.99 1.99 0 011.414.586l7 7a2 2 0 010 2.828l-5 5a2 2 0 01-2.828 0l-7-7A1.99 1.99 0 013 7V4a1 1 0 011-1z"
                />
              </svg>
              {t('binDesigner.tags.editAction')}
            </Button>

            {/* Duplicate */}
            <Button
              variant="ghost"
              fullWidth
              role="menuitem"
              onClick={handleAction(onDuplicate)}
              className="w-full px-3 py-2.5 justify-start text-left text-sm text-content hover:bg-surface flex items-center gap-2"
            >
              <svg
                className="w-4 h-4 text-content-secondary"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                />
              </svg>
              {t('common.duplicate')}
            </Button>

            {/* Create variant. Sits beside Duplicate deliberately: they are the
                same gesture with different consequences, and putting them apart
                would hide that a variant is the one that stays in step. */}
            {onCreateVariant && (
              <Button
                variant="ghost"
                fullWidth
                role="menuitem"
                onClick={handleAction(onCreateVariant)}
                className="w-full px-3 py-2.5 justify-start text-left text-sm text-content hover:bg-surface flex items-center gap-2"
              >
                <svg
                  className="w-4 h-4 text-content-secondary"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M6 3v12m0 0a3 3 0 103 3 3 3 0 00-3-3zm12-6a3 3 0 11-3-3 3 3 0 013 3zm0 0v3a4 4 0 01-4 4h-4"
                  />
                </svg>
                {t('binDesigner.variants.create')}
              </Button>
            )}

            {onCopySettings && (
              <Button
                variant="ghost"
                fullWidth
                role="menuitem"
                onClick={handleAction(onCopySettings)}
                className="w-full px-3 py-2.5 justify-start text-left text-sm text-content hover:bg-surface flex items-center gap-2"
              >
                <CopySettingsIcon className="text-content-secondary" />
                {t('binDesigner.settingsSync.action')}
              </Button>
            )}

            {onReset && (
              <Button
                variant="ghost"
                fullWidth
                role="menuitem"
                disabled={previewActive}
                title={previewActive ? t('binDesigner.preview.applyOrDiscardFirst') : undefined}
                onClick={handleAction(onReset)}
                className="w-full px-3 py-2.5 justify-start text-left text-sm text-content hover:bg-surface flex items-center gap-2"
              >
                <svg
                  className="w-4 h-4 shrink-0 text-content-secondary"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                  />
                </svg>
                {t('binDesigner.resetBin')}
              </Button>
            )}

            {/* Delete */}
            <div className="border-t border-stroke my-1" />
            <Button
              variant={isConfirmingDelete ? 'danger' : 'ghost'}
              fullWidth
              role="menuitem"
              onClick={handleDelete}
              className={`
                w-full px-3 py-2.5 justify-start text-left text-sm flex flex-col gap-0.5 transition-colors
                ${isConfirmingDelete ? '' : 'text-danger hover:bg-surface hover:text-danger'}
              `}
            >
              <span className="flex items-center gap-2">
                <svg
                  className="w-4 h-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                  />
                </svg>
                {isConfirmingDelete ? t('binDesigner.confirmDelete') : t('common.delete')}
              </span>
            </Button>
          </div>,
          document.body
        )}
    </div>
  );
}
