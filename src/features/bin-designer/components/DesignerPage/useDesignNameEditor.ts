/**
 * Hook managing inline design-name editing state and persistence.
 *
 * Handles click-to-edit, keyboard shortcuts (Enter/Escape), long-press for mobile,
 * initial save (when naming an unsaved bin), and rename persistence for existing designs.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import {
  isDesignPreviewActive,
  useDesignPreviewActive,
} from '@/features/bin-designer/store/designPreview';
import { useToastStore } from '@/core/store/toast';
import { useLayoutStore } from '@/core/store/layout';
import { isOk } from '@/core/result';
import {
  saveDesign,
  setActiveDesignId,
  updateDesignName,
} from '@/features/bin-designer/storage/DesignerStorage';
import { captureThumbnail } from '@/features/bin-designer/utils/thumbnail';
import {
  upsertRegistryEntry,
  renameRegistryEntry,
  registryEdgeFields,
  registryHeightFields,
  registryOverhangFields,
  registrySplitFields,
  registrySlantFields,
  registryKnifeRestFields,
} from '@/features/bin-designer/store/customBinRegistry';
import { binId, designId } from '@/core/types';
import { useTranslation } from '@/i18n';
import type { RefObject } from 'react';

export interface DesignNameEditor {
  isEditingName: boolean;
  /**
   * Naming an unsaved design saves it with a capture of the live scene, which
   * a design preview covers, so that first save waits for the preview to go.
   */
  firstSaveBlocked: boolean;
  editNameValue: string;
  nameInputRef: RefObject<HTMLInputElement | null>;
  setEditNameValue: (value: string) => void;
  handleNameClick: () => void;
  handleNameSubmit: () => void;
  handleNameKeyDown: (e: React.KeyboardEvent) => void;
  handleNameTouchStart: () => void;
  handleNameTouchEnd: () => void;
  startEditing: () => void;
}

export function useDesignNameEditor(): DesignNameEditor {
  const designName = useDesignerStore((s) => s.designName);
  const setDesignName = useDesignerStore((s) => s.setDesignName);
  const currentDesignId = useDesignerStore((s) => s.currentDesignId);
  const setCurrentDesignId = useDesignerStore((s) => s.setCurrentDesignId);
  const setSaveStatus = useDesignerStore((s) => s.setSaveStatus);
  const params = useDesignerStore((s) => s.params);
  const itemKind = useDesignerStore((s) => s.itemKind);
  const exportFileNameConfig = useDesignerStore((s) => s.exportFileNameConfig);
  const pendingBinLink = useDesignerStore((s) => s.pendingBinLink);
  const clearPendingBinLink = useDesignerStore((s) => s.clearPendingBinLink);
  const updateBin = useLayoutStore((s) => s.updateBin);
  const addToast = useToastStore((s) => s.addToast);
  const t = useTranslation();

  const previewActive = useDesignPreviewActive();
  const firstSaveBlocked = previewActive && !currentDesignId;
  const [isEditingName, setIsEditingName] = useState(false);
  const [editNameValue, setEditNameValue] = useState(designName);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isEditingName && nameInputRef.current) {
      nameInputRef.current.focus();
      nameInputRef.current.select();
    }
  }, [isEditingName]);

  const handleNameClick = useCallback(() => {
    if (firstSaveBlocked) return;
    setEditNameValue(designName);
    setIsEditingName(true);
  }, [designName, firstSaveBlocked]);

  const startEditing = useCallback(() => {
    if (firstSaveBlocked) return;
    setEditNameValue(designName);
    setIsEditingName(true);
  }, [designName, firstSaveBlocked]);

  const handleNameSubmit = useCallback(() => {
    // A preview that opened while the name was being typed blocks the save.
    if (!currentDesignId && isDesignPreviewActive()) {
      setIsEditingName(false);
      addToast(t('binDesigner.preview.applyOrDiscardFirst'), 'info');
      return;
    }
    const name = editNameValue.trim() || (itemKind === 'bin' ? 'Untitled Bin' : 'Untitled');
    setDesignName(name);
    setIsEditingName(false);

    // `params` belong to the open design only when it is a bin; other kinds
    // keep the last bin's, and their own autosave creates their record.
    if (itemKind !== 'bin') {
      if (currentDesignId) {
        void updateDesignName(designId(currentDesignId), name).then((result) => {
          if (isOk(result)) renameRegistryEntry(result.value.id, result.value.name);
        });
      }
      return;
    }

    // Persist rename for existing designs
    if (currentDesignId) {
      void updateDesignName(designId(currentDesignId), name).then((result) => {
        if (isOk(result)) {
          upsertRegistryEntry({
            id: result.value.id,
            name: result.value.name,
            width: params.width,
            depth: params.depth,
            height: params.height,
            ...registryEdgeFields(params),
            ...registryHeightFields(params),
            ...registryOverhangFields(params),
            ...registrySplitFields(params),
            ...registrySlantFields(params),
            ...registryKnifeRestFields(params),
            updatedAt: result.value.updatedAt,
          });
        }
      });
      return;
    }

    // First save: when user names an unsaved design, persist it
    if (!currentDesignId) {
      setSaveStatus('saving');
      const thumbnail = captureThumbnail();
      void saveDesign({ name, params, thumbnail, exportFileNameConfig }).then((result) => {
        if (isOk(result)) {
          setCurrentDesignId(result.value.id);
          setActiveDesignId(result.value.id);
          setSaveStatus('saved');
          upsertRegistryEntry({
            id: result.value.id,
            name: result.value.name,
            width: params.width,
            depth: params.depth,
            height: params.height,
            ...registryEdgeFields(params),
            ...registryHeightFields(params),
            ...registryOverhangFields(params),
            ...registrySplitFields(params),
            ...registrySlantFields(params),
            ...registryKnifeRestFields(params),
            updatedAt: result.value.updatedAt,
          });

          // Auto-link design to source bin if this was created from a bin
          if (pendingBinLink) {
            const linkResult = updateBin(binId(pendingBinLink), {
              linkedDesignId: result.value.id,
            });
            clearPendingBinLink();
            if (isOk(linkResult)) {
              addToast({
                message: t('binDesigner.designCreatedAndLinked'),
                type: 'success',
                duration: 4000,
              });
            }
          }
        } else {
          setSaveStatus('error');
        }
      });
    }
  }, [
    editNameValue,
    setDesignName,
    currentDesignId,
    itemKind,
    params,
    exportFileNameConfig,
    setCurrentDesignId,
    setSaveStatus,
    pendingBinLink,
    updateBin,
    clearPendingBinLink,
    addToast,
    t,
  ]);

  const handleNameKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') {
        handleNameSubmit();
      } else if (e.key === 'Escape') {
        setEditNameValue(designName);
        setIsEditingName(false);
      }
    },
    [handleNameSubmit, designName]
  );

  // Long-press handler for mobile name editing
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleNameTouchStart = useCallback(() => {
    if (firstSaveBlocked) return;
    longPressTimerRef.current = setTimeout(() => {
      setEditNameValue(designName);
      setIsEditingName(true);
    }, 500);
  }, [designName, firstSaveBlocked]);
  const handleNameTouchEnd = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  return {
    isEditingName,
    firstSaveBlocked,
    editNameValue,
    nameInputRef,
    setEditNameValue,
    handleNameClick,
    handleNameSubmit,
    handleNameKeyDown,
    handleNameTouchStart,
    handleNameTouchEnd,
    startEditing,
  };
}
