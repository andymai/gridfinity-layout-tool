import type { LayoutEntry } from '@/core/types';
import { LayoutThumbnail } from '@/shared/components/LayoutThumbnail';
import { shownEditTime } from '@/shared/utils/editStamp';
import { LayoutActions } from '../LayoutActions';
import { useTranslation, useFormatting } from '@/i18n';
import { Input, useInlineEdit } from '@/design-system';

interface LayoutGridItemProps {
  entry: LayoutEntry;
  isActive: boolean;
  isFocused: boolean;
  isOnlyLayout: boolean;
  onSelect: () => void;
  onRename: (newName: string) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onCopyLink: () => void;
  onDownload: () => void;
  onMoveToFolder?: () => void;
  onFocus: () => void;
  itemRef?: (el: HTMLDivElement | null) => void;
}

/**
 * Grid card view for a layout in the layout manager.
 * Shows larger thumbnail with name and metadata below.
 */
export function LayoutGridItem({
  entry,
  isActive,
  isFocused,
  isOnlyLayout,
  onSelect,
  onRename,
  onDuplicate,
  onDelete,
  onCopyLink,
  onDownload,
  onMoveToFolder,
  onFocus,
  itemRef,
}: LayoutGridItemProps) {
  const t = useTranslation();
  const { formatRelativeDate } = useFormatting();

  const {
    isEditing,
    editingValue,
    inputRef,
    startEditing,
    handleChange,
    handleFinish,
    handleKeyDown,
  } = useInlineEdit({
    initialValue: entry.name,
    onSave: onRename,
  });

  const handleItemKeyDown = (e: React.KeyboardEvent) => {
    if (isEditing) return;
    // Keys from the row's buttons bubble here, and so do keys from its menu,
    // which portals out of the row's DOM but not out of its React tree.
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect();
    }
  };

  return (
    <div
      ref={itemRef}
      role="option"
      aria-selected={isActive}
      aria-current={isActive ? 'true' : undefined}
      tabIndex={isFocused ? 0 : -1}
      data-layout-card
      className={`
        w-full text-left rounded-lg overflow-hidden
        border-2 transition-colors cursor-pointer
        focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface-secondary
        ${isActive ? 'border-accent' : 'border-transparent hover:border-accent/50'}
      `}
      onClick={() => !isEditing && onSelect()}
      onKeyDown={handleItemKeyDown}
      onFocus={onFocus}
    >
      <div className="aspect-[4/3] relative flex items-center justify-center bg-surface-secondary">
        <LayoutThumbnail
          preview={entry.preview}
          size={180}
          showLabels
          className="max-w-full max-h-full"
        />
        {isActive && (
          <span
            className="absolute top-1.5 right-1.5 rounded bg-accent px-1.5 py-0.5 text-micro font-semibold uppercase tracking-wide text-on-dark"
            aria-label={t('layouts.currentlyActiveLayout')}
          >
            {t('layouts.active')}
          </span>
        )}
      </div>

      <div className="px-2 py-1.5 bg-surface-secondary">
        {isEditing ? (
          <Input
            ref={inputRef}
            type="text"
            value={editingValue}
            onChange={(e) => handleChange(e.target.value)}
            onBlur={handleFinish}
            onKeyDown={handleKeyDown}
            onClick={(e) => e.stopPropagation()}
            size="sm"
            fullWidth
            className="text-sm"
            maxLength={64}
            aria-label={t('layouts.layoutName')}
          />
        ) : (
          <h3
            className="font-medium text-content text-sm leading-tight line-clamp-1"
            title={entry.name}
          >
            {entry.name}
          </h3>
        )}

        <p className="text-xs text-content-secondary mt-0.5">
          {entry.preview.binCount} {t('layouts.bins')} · {entry.preview.drawerWidth}×
          {entry.preview.drawerDepth}
        </p>

        <div className="flex items-center justify-between mt-1">
          <span className="text-micro text-content-tertiary">
            {formatRelativeDate(shownEditTime(entry), false)}
          </span>

          <LayoutActions
            entry={entry}
            isOnlyLayout={isOnlyLayout}
            onCopyLink={onCopyLink}
            onDownload={onDownload}
            onRename={startEditing}
            onDuplicate={onDuplicate}
            onDelete={onDelete}
            onMoveToFolder={onMoveToFolder}
          />
        </div>

        {entry.forkedFrom && (
          <div className="text-micro text-content-tertiary truncate mt-0.5">
            {t('layouts.forkedFromName', { name: entry.forkedFrom.name })}
          </div>
        )}
      </div>
    </div>
  );
}
