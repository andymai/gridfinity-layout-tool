/**
 * Responsive header/action bar for the bin designer.
 *
 * Desktop: ToolSwitcher + name editing + designs/export buttons | save status + undo/redo + support links
 * Mobile/Tablet: Compact ToolSwitcher + name (tap=list, long-press=rename) | save status + action buttons
 */

import type { ReactNode } from 'react';
import { Button, IconButton, Input, Menu, PlusIcon, cn } from '@/design-system';
import { ToolSwitcher } from '@/shared/components/ToolSwitcher';
import { HeaderSupportLinks } from '@/shared/components/HeaderSupportLinks';
import { useCompactHeaderLinks } from '@/shared/hooks/useCompactHeaderLinks';
import { useEngineReady } from '@/shared/hooks/useEngineReady';
import { HEADER_FIT_ROW } from '@/shared/hooks/useHeaderFit';
import { ICON_PATHS } from '@/shared/constants/iconPaths';
import { PHONE_ACTIONS, REDO_GIVES_WAY } from '@/shared/utils/phoneHeader';
import type { AskAiSlots } from '@/shared/types/askAiSlots';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { useCommunityPublishEntry } from '@/features/bin-designer/hooks/useCommunityPublish';
import { useExportBlock } from '@/features/bin-designer/hooks/useExportBlock';
import { useDesignPreviewActive } from '@/features/bin-designer/store/designPreview';
import { useShallow } from 'zustand/react/shallow';
import { useTranslation } from '@/i18n';
import { SaveStatusIndicator } from '@/shared/components/SaveStatusIndicator';
import { LayoutDesignSwitch } from '../LayoutDesignSwitch';
import { AddToLayoutButton } from '../AddToLayoutButton';
import { BackToLayoutButton } from '../BackToLayoutButton';
import { CopySettingsMenu } from '../CopySettingsMenu';
import { useCopySettings } from '../../hooks/useCopySettings';
import { useNewDesign } from '../../hooks/useNewDesign';
import { useVariantContext } from '../../hooks/useVariantContext';
import { resetOpenBin } from '../../utils/resetOpenBin';
import type { DesignNameEditor } from './useDesignNameEditor';

/** Platform modifier key for keyboard shortcut hints */
const MOD_KEY =
  typeof navigator !== 'undefined' && /mac/i.test(navigator.userAgent) ? '\u2318' : 'Ctrl';

interface DesignerHeaderProps {
  isDesktop: boolean;
  isMobile: boolean;
  nameEditor: DesignNameEditor;
  AskAiButton?: AskAiSlots['AskAiButton'];
}

/**
 * History-clock glyph. Defined once because the desktop and mobile branches of
 * this header both render it, and a control that exists in only one of the two
 * is exactly how a designer feature ends up desktop-only.
 */
function VersionsIcon() {
  return (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M12 8v4l3 2m6-2a9 9 0 11-3.51-7.14M21 3v4h-4"
      />
    </svg>
  );
}

function CommunityIcon() {
  return (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      {ICON_PATHS.community.map((d) => (
        <path key={d} strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={d} />
      ))}
    </svg>
  );
}

const EXPORT_HINT_ID = 'export-disabled-hint';

interface ExportHintProps {
  reason: string | undefined;
  children: ReactNode;
}

function ExportHint({ reason, children }: ExportHintProps) {
  return (
    <span className="inline-flex" title={reason}>
      {children}
      {reason && (
        <span id={EXPORT_HINT_ID} className="sr-only">
          {reason}
        </span>
      )}
    </span>
  );
}

export function DesignerHeader({
  isDesktop,
  isMobile,
  nameEditor,
  AskAiButton,
}: DesignerHeaderProps) {
  const t = useTranslation();
  const compactLinks = useCompactHeaderLinks();
  const saveStatus = useDesignerStore((s) => s.saveStatus);
  const designName = useDesignerStore((s) => s.designName);
  const setDesignListOpen = useDesignerStore((s) => s.setDesignListOpen);
  const setVersionsOpen = useDesignerStore((s) => s.setVersionsOpen);
  const copySettings = useCopySettings();
  const startNewDesign = useNewDesign();
  const currentDesignId = useDesignerStore((s) => s.currentDesignId);
  const variant = useVariantContext(isDesktop ? null : currentDesignId);
  const isBin = useDesignerStore((s) => s.itemKind === 'bin');
  const setExportDialogOpen = useDesignerStore((s) => s.setExportDialogOpen);
  const canExport = useDesignerStore(
    (s) =>
      s.generation.mesh !== null &&
      s.generation.mesh.error === null &&
      s.generation.mesh.vertices !== null &&
      s.generation.mesh.normals !== null
  );
  const { canUndo, canRedo } = useDesignerStore(
    useShallow((s) => ({
      canUndo: s.history.past.length > 0,
      canRedo: s.history.future.length > 0,
    }))
  );
  const undo = useDesignerStore((s) => s.undo);
  const redo = useDesignerStore((s) => s.redo);
  const { canPublish, openPublish } = useCommunityPublishEntry();
  // Export and publish capture the live scene, which a design preview covers.
  const previewActive = useDesignPreviewActive();
  const previewBlocked = t('binDesigner.preview.applyOrDiscardFirst');
  const exportDisabled = !canExport || previewActive;
  const exportReason = useExportBlock(!exportDisabled, useEngineReady())?.text;
  const publishHint = previewActive ? previewBlocked : t('community.publish.form.preparingPreview');

  // A tablet header has no room for these two either: the name would shrink to a letter.
  const newItem = (
    <Menu.Item onClick={() => void startNewDesign()}>{t('binDesigner.newDesign')}</Menu.Item>
  );
  const resetItem = isBin && !variant.isVariant && (
    <Menu.Item
      onClick={() => resetOpenBin(t)}
      disabled={previewActive || variant.isLoading}
      title={previewActive ? previewBlocked : undefined}
    >
      {t('binDesigner.resetBin')}
    </Menu.Item>
  );

  // A phone header has room for the name and four buttons. The name opens the
  // design list, so on a phone these fold into the menu.
  const phoneMenuItems = (
    <>
      {newItem}
      {isBin && (
        <Menu.Item
          onClick={() => setExportDialogOpen(true)}
          disabled={exportDisabled}
          title={previewActive ? previewBlocked : undefined}
        >
          {t('common.export')}
        </Menu.Item>
      )}
      <Menu.Item
        onClick={openPublish}
        disabled={!canPublish}
        title={previewActive ? previewBlocked : t('community.publishButtonAria')}
      >
        {t('community.publishButton')}
      </Menu.Item>
      <Menu.Item onClick={() => setVersionsOpen(true)}>{t('binDesigner.versions.open')}</Menu.Item>
      {isBin && (
        <>
          <Menu.Item
            onClick={() => copySettings.toOthers('header')}
            disabled={previewActive}
            title={previewActive ? previewBlocked : undefined}
          >
            {t('binDesigner.settingsSync.title')}
          </Menu.Item>
          <Menu.Item
            onClick={() => void copySettings.fromAnother('header')}
            disabled={previewActive}
            title={previewActive ? previewBlocked : undefined}
          >
            {t('binDesigner.settingsSync.titleFrom')}
          </Menu.Item>
        </>
      )}
      {resetItem}
    </>
  );

  const {
    isEditingName,
    editNameValue,
    nameInputRef,
    setEditNameValue,
    handleNameSubmit,
    handleNameKeyDown,
    handleNameTouchStart,
    handleNameTouchEnd,
    startEditing,
    firstSaveBlocked,
  } = nameEditor;

  return (
    <header className="h-12 flex items-center justify-between px-4 bg-surface-secondary border-b border-stroke-subtle">
      {isDesktop ? (
        /* ---- Desktop action bar ---- */
        <>
          <div className="flex items-center gap-3 min-w-0">
            <ToolSwitcher labelsFromXl />

            <BackToLayoutButton />

            {/* Design name (click to rename inline) */}
            {isEditingName ? (
              <Input
                ref={nameInputRef}
                value={editNameValue}
                onChange={(e) => setEditNameValue(e.target.value)}
                onBlur={handleNameSubmit}
                onKeyDown={handleNameKeyDown}
                maxLength={50}
                aria-label={t('binDesigner.designName')}
                size="sm"
                wrapperClassName="max-w-[200px] border-accent shadow-[0_0_0_3px_var(--color-primary-muted)]"
                // The field takes the width of its text, as the name does, so the start of an edit moves nothing.
                className="text-sm field-sizing-content min-w-12 flex-none max-w-full"
              />
            ) : (
              <Button
                variant="ghost"
                onClick={startEditing}
                disabled={firstSaveBlocked}
                className="inline-block px-3 py-1.5 text-sm font-normal rounded-md transition-all hover:scale-[1.02] text-content-secondary bg-transparent hover:bg-surface-hover hover:text-content truncate max-w-[200px]"
                title={firstSaveBlocked ? previewBlocked : t('binDesigner.clickToRename')}
              >
                {designName}
              </Button>
            )}

            <LayoutDesignSwitch />

            {/* Designs switcher button */}
            <Button
              variant="ghost"
              onClick={() => setDesignListOpen(true)}
              className="px-2 py-1.5 text-sm font-normal rounded-md transition-all text-content-secondary bg-transparent hover:bg-surface-hover hover:text-content flex items-center gap-1.5"
              title={t('binDesigner.openDesignList')}
              aria-label={t('binDesigner.openDesignList')}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"
                />
              </svg>
              <span className="hidden 2xl:inline">{t('binDesigner.designs')}</span>
            </Button>

            <Button
              variant="ghost"
              onClick={() => void startNewDesign()}
              className="px-2 py-1.5 text-sm font-normal rounded-md transition-all text-content-secondary bg-transparent hover:bg-surface-hover hover:text-content flex items-center gap-1.5"
              title={t('binDesigner.newDesign')}
              aria-label={t('binDesigner.newDesign')}
            >
              <PlusIcon className="w-4 h-4" />
              {/* The room between 2xl and here goes to its neighbours: German labels wrap below this. */}
              <span className="hidden whitespace-nowrap min-[2000px]:inline">
                {t('binDesigner.newDesign')}
              </span>
            </Button>

            {/* Export button */}
            {isBin && (
              <ExportHint reason={exportReason}>
                <Button
                  variant="ghost"
                  onClick={() => setExportDialogOpen(true)}
                  disabled={exportDisabled}
                  className="px-2 py-1.5 text-sm font-normal rounded-md transition-all text-content-secondary bg-transparent hover:bg-surface-hover hover:text-content flex items-center gap-1.5"
                  title={exportReason ? undefined : t('binDesigner.exportSTL')}
                  aria-label={t('binDesigner.exportBinAsStl')}
                  aria-describedby={exportReason ? EXPORT_HINT_ID : undefined}
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                    />
                  </svg>
                  <span className="hidden 2xl:inline">{t('common.export')}</span>
                </Button>
              </ExportHint>
            )}

            {isBin && <CopySettingsMenu variant="header" />}

            <AddToLayoutButton />

            {/* Publish button (community showcase) */}
            {!canPublish && (
              <span id="community-publish-disabled-hint" className="sr-only">
                {publishHint}
              </span>
            )}
            <Button
              variant="ghost"
              onClick={openPublish}
              disabled={!canPublish}
              className="relative px-2 py-1.5 text-sm font-normal rounded-md transition-all text-content-secondary bg-transparent hover:bg-surface-hover hover:text-content flex items-center gap-1.5"
              title={previewActive ? previewBlocked : t('community.publishButtonAria')}
              aria-label={t('community.publishButtonAria')}
              aria-describedby={canPublish ? undefined : 'community-publish-disabled-hint'}
            >
              <CommunityIcon />
              <span className="hidden whitespace-nowrap min-[1920px]:inline">
                {t('community.publishButton')}
              </span>
            </Button>
          </div>

          <div className={HEADER_FIT_ROW}>
            <SaveStatusIndicator status={saveStatus} hold={!compactLinks} />

            <div className="flex items-center">
              <IconButton
                variant="ghost"
                touchTarget={false}
                onClick={undo}
                disabled={!canUndo}
                title={t('header.undo', { mod: MOD_KEY })}
                aria-label={t('header.undo', { mod: MOD_KEY })}
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6"
                  />
                </svg>
              </IconButton>
              <IconButton
                variant="ghost"
                touchTarget={false}
                onClick={redo}
                disabled={!canRedo}
                title={t('header.redo', { mod: MOD_KEY })}
                aria-label={t('header.redo', { mod: MOD_KEY })}
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M21 10h-10a8 8 0 00-8 8v2M21 10l-6 6m6-6l-6-6"
                  />
                </svg>
              </IconButton>
              <IconButton
                variant="ghost"
                touchTarget={false}
                onClick={() => setVersionsOpen(true)}
                title={t('binDesigner.versions.open')}
                aria-label={t('binDesigner.versions.open')}
              >
                <VersionsIcon />
              </IconButton>
            </div>
            <div className="w-px h-6 bg-stroke-subtle mx-2" />
            <HeaderSupportLinks
              compact={compactLinks}
              keepKofi
              askAi={AskAiButton && <AskAiButton />}
            />
          </div>
        </>
      ) : (
        /* ---- Mobile/Tablet action bar ---- */
        <>
          <ToolSwitcher compact iconOnly />
          {!isMobile && <BackToLayoutButton compact />}

          {/* Design name - center, tap opens design list, long-press/context-menu renames */}
          {isEditingName ? (
            <Input
              ref={nameInputRef}
              value={editNameValue}
              onChange={(e) => setEditNameValue(e.target.value)}
              onBlur={handleNameSubmit}
              onKeyDown={handleNameKeyDown}
              maxLength={50}
              aria-label={t('binDesigner.designName')}
              size="sm"
              wrapperClassName="mx-3 min-w-0 flex-1 border-accent shadow-[0_0_0_3px_var(--color-primary-muted)]"
              className="text-sm"
            />
          ) : (
            <Button
              variant="ghost"
              onClick={() => setDesignListOpen(true)}
              onContextMenu={(e) => {
                e.preventDefault();
                startEditing();
              }}
              onTouchStart={handleNameTouchStart}
              onTouchMove={handleNameTouchEnd}
              onTouchEnd={handleNameTouchEnd}
              onTouchCancel={handleNameTouchEnd}
              className="flex-1 mx-3 min-w-0 flex items-center justify-center gap-1 px-2 py-1 text-sm font-normal rounded-md text-content-secondary bg-transparent hover:bg-surface-hover"
              title={t('binDesigner.clickToRename')}
            >
              <span className="truncate">{designName}</span>
              <svg
                className="w-3 h-3 flex-shrink-0 text-content-tertiary"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M19 9l-7 7-7-7"
                />
              </svg>
            </Button>
          )}

          <div className={cn('flex items-center gap-0.5 flex-shrink-0', PHONE_ACTIONS)}>
            <SaveStatusIndicator status={saveStatus} compact />

            {!isMobile && (
              <>
                {/* Designs button */}
                <IconButton
                  variant="ghost"
                  onClick={() => setDesignListOpen(true)}
                  title={t('binDesigner.savedDesigns')}
                  aria-label={t('binDesigner.openDesignList')}
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"
                    />
                  </svg>
                </IconButton>

                {/* Export button */}
                {isBin && (
                  <ExportHint reason={exportReason}>
                    <IconButton
                      variant="ghost"
                      onClick={() => setExportDialogOpen(true)}
                      disabled={exportDisabled}
                      aria-label={t('binDesigner.exportBinAsStl')}
                      aria-describedby={exportReason ? EXPORT_HINT_ID : undefined}
                    >
                      <svg
                        className="h-4 w-4"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5 5-5M12 15V3"
                        />
                      </svg>
                    </IconButton>
                  </ExportHint>
                )}

                <AddToLayoutButton />

                {/* Publish button (community showcase) */}
                {!canPublish && (
                  <span id="community-publish-disabled-hint" className="sr-only">
                    {publishHint}
                  </span>
                )}
                <IconButton
                  variant="ghost"
                  className="relative"
                  onClick={openPublish}
                  disabled={!canPublish}
                  aria-label={t('community.publishButtonAria')}
                  aria-describedby={canPublish ? undefined : 'community-publish-disabled-hint'}
                >
                  <CommunityIcon />
                </IconButton>
              </>
            )}

            {/* Undo/Redo */}
            <IconButton
              variant="ghost"
              onClick={undo}
              disabled={!canUndo}
              aria-label={t('header.undo', { mod: MOD_KEY })}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6"
                />
              </svg>
            </IconButton>
            <IconButton
              variant="ghost"
              onClick={redo}
              disabled={!canRedo}
              className={REDO_GIVES_WAY}
              aria-label={t('header.redo', { mod: MOD_KEY })}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 10h-10a8 8 0 00-8 8v2M21 10l-6 6m6-6l-6-6"
                />
              </svg>
            </IconButton>
            {!isMobile && (
              <IconButton
                variant="ghost"
                onClick={() => setVersionsOpen(true)}
                aria-label={t('binDesigner.versions.open')}
              >
                <VersionsIcon />
              </IconButton>
            )}
            {!isMobile && isBin && <CopySettingsMenu variant="icon" />}
            {AskAiButton && <AskAiButton iconOnly={isMobile} />}
            <HeaderSupportLinks
              compact
              showLanguage={!isMobile}
              leadingItems={
                isMobile ? (
                  phoneMenuItems
                ) : (
                  <>
                    {newItem}
                    {resetItem}
                  </>
                )
              }
            />
          </div>
        </>
      )}
    </header>
  );
}
