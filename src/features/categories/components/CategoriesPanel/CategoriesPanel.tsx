import { useId, useState, useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore, useSettingsStore } from '@/core/store';
import { useSelectionStore } from '@/core/store/selection';
import { useViewStore } from '@/core/store/view';
import { CONSTRAINTS, CATEGORY_COLOR_PALETTE, DEFAULT_CATEGORIES } from '@/core/constants';
import { ConfirmDialog } from '@/shared/components/ConfirmDialog';
import { useToastStore } from '@/core/store/toast';
import { mlTracking } from '@/shared/analytics/useMLTracking';
import { useTranslation } from '@/i18n';
import { useCategoryManager } from '../../hooks/useCategoryManager';
import { Button, IconButton, Input, PlusIcon, XIcon } from '@/design-system';
import { PanelSection } from '@/shared/components/PanelSection';
import { StickyGroupHeader } from '@/shared/components/StickyGroupHeader';
import { LayoutTip } from '@/shared/components/LayoutTip';

interface ColorPaletteGridProps {
  selectedColor: string;
  onColorSelect: (color: string) => void;
  t: ReturnType<typeof useTranslation>;
  id?: string;
}

function ColorPaletteGrid({ selectedColor, onColorSelect, t, id }: ColorPaletteGridProps) {
  return (
    <div
      id={id}
      role="group"
      aria-label={t('categories.changeColor')}
      className="grid grid-cols-7 gap-1.5"
    >
      {CATEGORY_COLOR_PALETTE.map(({ color, nameKey }) => {
        const name = t(nameKey);
        return (
          <IconButton
            key={color}
            size="sm"
            touchTarget={false}
            onClick={() => onColorSelect(color)}
            className="w-6 h-6 hover:scale-110 hover:bg-transparent"
            style={{
              boxShadow:
                selectedColor === color ? '0 0 0 2px var(--color-primary)' : 'var(--shadow-sm)',
            }}
            title={name}
            aria-label={t('categories.setColorTo', { name })}
            pressed={selectedColor === color}
          >
            <span
              className="block w-full h-full rounded"
              style={{ backgroundColor: color }}
              aria-hidden="true"
            />
          </IconButton>
        );
      })}
    </div>
  );
}

// Tertiary text falls under 4.5:1 on the selected row's --bg-active fill.
const countTone = (isActive: boolean): string =>
  isActive ? 'text-content-secondary' : 'text-content-tertiary';

export function CategoriesPanel() {
  const t = useTranslation();
  const [colorPickerId, setColorPickerId] = useState<string | null>(null);
  const paletteIdPrefix = useId();
  const [hoveredCategoryId, setHoveredCategoryId] = useState<string | null>(null);
  const [showSaveCategoriesConfirm, setShowSaveCategoriesConfirm] = useState(false);
  const colorPickerRef = useRef<HTMLDivElement>(null);
  const editingRef = useRef<HTMLDivElement>(null);

  const { categories } = useLayoutStore(
    useShallow((state) => ({
      categories: state.layout.categories,
    }))
  );
  const selectedBinIds = useSelectionStore((state) => state.selectedBinIds);
  const setHighlightedCategoryId = useViewStore((state) => state.setHighlightedCategoryId);
  const saveCategoriesAsDefaults = useSettingsStore((state) => state.saveCategoriesAsDefaults);
  const savedDefaults = useSettingsStore((state) => state.settings.defaultCategories);
  const panelRef = useRef<HTMLDivElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const focusAfterSaveRef = useRef(false);

  // The dialog gives focus back to its opener as it closes, but the save takes
  // the pin away, so focus would drop to the page. This runs after that cleanup.
  useEffect(() => {
    if (showSaveCategoriesConfirm || !focusAfterSaveRef.current) return;
    focusAfterSaveRef.current = false;
    const add = addButtonRef.current;
    const target =
      add && !add.disabled
        ? add
        : panelRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    target?.focus();
  }, [showSaveCategoriesConfirm]);
  const defaults = savedDefaults ?? DEFAULT_CATEGORIES;
  const matchesDefaults =
    categories.length === defaults.length &&
    categories.every(
      (c, i) =>
        c.name === defaults[i]?.name && c.color.toLowerCase() === defaults[i]?.color.toLowerCase()
    );
  const addToast = useToastStore((state) => state.addToast);

  const {
    binCounts,
    activeCategoryId,
    canAddCategory,
    editingId,
    setEditingId,
    selectCategory,
    addCategory,
    updateCategoryField,
    deleteConfirm,
    requestDelete,
    confirmDelete,
    cancelDelete,
  } = useCategoryManager({
    onSelectionApplied: (firstBin, categoryName, count) => {
      mlTracking.trackCategory(firstBin, categoryName, count);
    },
  });

  // Cleanup: Clear highlighted category when panel unmounts (e.g., sidebar collapses)
  useEffect(() => {
    return () => {
      setHighlightedCategoryId(null);
    };
  }, [setHighlightedCategoryId]);

  // Close edit mode or color picker on click outside or Escape
  useEffect(() => {
    if (!editingId && !colorPickerId) return;
    // The delete confirmation sits outside the edit row, so while it is open
    // its clicks and its Escape would otherwise read as leaving the edit.
    const keepEditing = deleteConfirm !== null;

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target;
      // Guard against null target or non-Node target (rare but possible in DOM)
      if (!(target instanceof Node)) return;

      // Close color picker if clicking outside it
      if (colorPickerId && colorPickerRef.current && !colorPickerRef.current.contains(target)) {
        setColorPickerId(null);
      }

      // Close edit mode if clicking outside the editing area
      if (editingId && !keepEditing && editingRef.current && !editingRef.current.contains(target)) {
        setEditingId(null);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setColorPickerId(null);
        if (!keepEditing) setEditingId(null);
      }
    };

    // Small delay to avoid immediate trigger from the click that opened the mode
    const timer = setTimeout(() => {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }, 50);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [editingId, colorPickerId, setEditingId, deleteConfirm]);

  const handleSaveCategoriesAsDefaults = () => {
    saveCategoriesAsDefaults(categories);
    focusAfterSaveRef.current = true;
    setShowSaveCategoriesConfirm(false);
    addToast(t('toast.categoriesSavedAsDefaults'), 'success');
  };

  const actionButtons = (
    <div className="flex items-center gap-1">
      {!matchesDefaults && (
        <IconButton
          size="sm"
          touchTarget={false}
          onClick={() => setShowSaveCategoriesConfirm(true)}
          className="w-7 h-7"
          title={t('categories.saveAsDefaultsTitle')}
          aria-label={t('categories.saveAsDefaults')}
        >
          <svg
            className="w-4 h-4"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path d="M12 17v5M9 3h6v2l-1 1v4l3 3v2H7v-2l3-3V6L9 5V3z" />
          </svg>
        </IconButton>
      )}
      <IconButton
        ref={addButtonRef}
        size="sm"
        touchTarget={false}
        onClick={addCategory}
        disabled={!canAddCategory}
        className="w-7 h-7"
        title={t('categories.addCategory')}
        aria-label={t('categories.addCategory')}
      >
        <PlusIcon className="w-4 h-4" />
      </IconButton>
    </div>
  );

  return (
    <div ref={panelRef}>
      <StickyGroupHeader
        variant="band"
        title={t('common.categories')}
        docsSection="layoutCategories"
        tip={<LayoutTip tip="categories" feature={t('common.categories')} />}
        actions={actionButtons}
      >
        <PanelSection>
          <div className="space-y-1">
            {categories.map((category) => {
              const isActive = category.id === activeCategoryId;
              const isEditing = editingId === category.id;
              const binCount = binCounts.get(category.id) || 0;
              const canDelete = binCount === 0 && categories.length > CONSTRAINTS.CATEGORIES_MIN;
              const isHovered = hoveredCategoryId === category.id;

              return (
                // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- keyboard users interact with inner buttons
                <div
                  key={category.id}
                  className={`group relative flex items-center gap-2 p-2 rounded-md cursor-pointer min-w-0 transition-colors duration-150 ${isActive ? 'bg-[var(--bg-active)]' : 'hover:bg-surface-hover'}`}
                  onClick={() => selectCategory(category.id, category.name)}
                  onMouseEnter={() => {
                    setHoveredCategoryId(category.id);
                    setHighlightedCategoryId(category.id);
                  }}
                  onMouseLeave={() => {
                    setHoveredCategoryId(null);
                    setHighlightedCategoryId(null);
                  }}
                >
                  {isEditing ? (
                    <div
                      ref={editingRef}
                      className="flex flex-col gap-2 w-full"
                      role="presentation"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {/* Name input - auto-saves on change */}
                      <Input
                        size="sm"
                        value={category.name}
                        onChange={(e) => updateCategoryField(category.id, 'name', e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && setEditingId(null)}
                        fullWidth
                        // oxlint-disable-next-line jsx-a11y/no-autofocus -- Intentional autofocus for modal/dialog UX
                        autoFocus
                        placeholder={t('categories.categoryNamePlaceholder')}
                      />
                      <ColorPaletteGrid
                        selectedColor={category.color}
                        onColorSelect={(color) => updateCategoryField(category.id, 'color', color)}
                        t={t}
                      />
                      {/* Footer row: hint + delete link */}
                      <div className="flex items-center justify-between text-xs text-content-tertiary mt-0.5">
                        <span>{t('categories.clickOutsideToClose')}</span>
                        {canDelete && (
                          <Button
                            variant="ghost"
                            onClick={(e) => {
                              e.stopPropagation();
                              requestDelete(category.id, category.name);
                            }}
                            className="text-content-tertiary hover:text-error px-0 py-0 hover:bg-transparent"
                            aria-label={t('categories.deleteCategory')}
                          >
                            {t('common.delete')}
                          </Button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Color swatch with checkmark overlay - click to open quick color picker */}
                      <IconButton
                        size="sm"
                        touchTarget={false}
                        className="relative w-5 h-5 rounded flex-shrink-0 shadow-sm hover:scale-110 hover:ring-2 hover:ring-accent/50 hover:bg-transparent"
                        style={{ backgroundColor: category.color }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setColorPickerId(colorPickerId === category.id ? null : category.id);
                        }}
                        title={t('categories.changeColor')}
                        aria-label={t('categories.changeColor')}
                        aria-expanded={colorPickerId === category.id}
                        aria-controls={
                          colorPickerId === category.id
                            ? `${paletteIdPrefix}-${category.id}`
                            : undefined
                        }
                      >
                        {isActive && (
                          <svg
                            className="absolute inset-0 w-5 h-5 p-0.5"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="white"
                            style={{ filter: 'drop-shadow(0 0 1px rgba(0,0,0,0.8))' }}
                            aria-hidden="true"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={3}
                              d="M5 13l4 4L19 7"
                            />
                          </svg>
                        )}
                      </IconButton>

                      {colorPickerId === category.id && (
                        <div
                          ref={colorPickerRef}
                          className="absolute left-0 top-full mt-0.5 z-50 p-2 bg-surface-elevated border border-stroke-subtle rounded-lg shadow-lg animate-scale-in w-[calc(100%-0.5rem)]"
                          role="presentation"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <ColorPaletteGrid
                            id={`${paletteIdPrefix}-${category.id}`}
                            selectedColor={category.color}
                            onColorSelect={(color) => {
                              updateCategoryField(category.id, 'color', color);
                              setColorPickerId(null);
                            }}
                            t={t}
                          />
                        </div>
                      )}
                      {/* Category name - click to select, double-click to edit */}
                      <Button
                        variant="ghost"
                        className="flex-1 min-w-0 text-left justify-start px-0 py-0 hover:bg-transparent"
                        onClick={(e) => {
                          e.stopPropagation();
                          selectCategory(category.id, category.name);
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setColorPickerId(null);
                          setEditingId(category.id);
                        }}
                        aria-pressed={isActive}
                        aria-label={
                          selectedBinIds.length > 0
                            ? t('categories.applyToSelectedBins', {
                                name: category.name,
                                count: selectedBinIds.length,
                              })
                            : isActive
                              ? t('categories.selectedForNewBins', { name: category.name })
                              : t('categories.selectForNewBins', { name: category.name })
                        }
                        title={
                          selectedBinIds.length > 0
                            ? t('categories.applyToCount', { count: selectedBinIds.length })
                            : undefined
                        }
                      >
                        <span className="text-sm truncate text-content block">{category.name}</span>
                      </Button>
                      {/* Edit button - appears on hover */}
                      <IconButton
                        size="sm"
                        touchTarget={false}
                        onClick={(e) => {
                          e.stopPropagation();
                          setColorPickerId(null);
                          setEditingId(category.id);
                        }}
                        className="[@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 -my-1 flex-shrink-0"
                        title={t('categories.editCategory')}
                        aria-label={t('categories.editCategoryAria', { name: category.name })}
                      >
                        <svg
                          className="w-3.5 h-3.5 text-content-secondary"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
                          />
                        </svg>
                      </IconButton>
                      {/* Delete button - appears on hover for unused categories */}
                      {canDelete && (
                        <IconButton
                          variant="dangerGhost"
                          size="sm"
                          touchTarget={false}
                          onClick={(e) => {
                            e.stopPropagation();
                            requestDelete(category.id, category.name);
                          }}
                          className="[@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 -my-1 text-content-tertiary flex-shrink-0"
                          title={t('categories.deleteCategory')}
                          aria-label={t('categories.deleteCategoryAria', { name: category.name })}
                        >
                          <XIcon className="w-3.5 h-3.5" />
                        </IconButton>
                      )}
                      {/* Bin count badge - only rendered when category has bins */}
                      {binCount > 0 && (
                        <span
                          className={`text-micro min-w-[20px] text-center px-1.5 py-0.5 rounded-full flex-shrink-0 transition-colors ${
                            isHovered ? 'bg-accent/20 text-accent' : countTone(isActive)
                          }`}
                          title={t('categories.binsUseCategory', { count: binCount })}
                        >
                          {binCount}
                        </span>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </PanelSection>
      </StickyGroupHeader>

      <ConfirmDialog
        isOpen={deleteConfirm !== null}
        title={t('categories.confirmDelete.title')}
        message={t('categories.confirmDelete.message', { name: deleteConfirm?.name || '' })}
        confirmText={t('categories.confirmDelete.confirm')}
        destructive
        onConfirm={confirmDelete}
        onCancel={cancelDelete}
      />

      <ConfirmDialog
        isOpen={showSaveCategoriesConfirm}
        title={t('settings.confirmSaveCategories.title')}
        message={`${t('settings.confirmSaveCategories.message', { count: categories.length })}\n\n${categories.map((c) => c.name).join(', ')}`}
        confirmText={t('common.save')}
        onConfirm={handleSaveCategoriesAsDefaults}
        onCancel={() => setShowSaveCategoriesConfirm(false)}
      />
    </div>
  );
}
