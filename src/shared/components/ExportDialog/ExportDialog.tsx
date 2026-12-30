/**
 * Shared export dialog for downloading 3D model files.
 *
 * Props-driven component used by both the bin designer and baseplate generator.
 * Renders format selector, editable filename with style switcher, optional
 * split export banner, optional print estimates, progress bar, and download
 * button(s).
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, Checkbox, Input } from '@/design-system';
import { Dialog } from '@/design-system/Dialog';
import { ProgressBar } from '@/design-system/ProgressBar';
import { useTranslation } from '@/i18n';
import { SubHeader } from '@/shared/components/PanelText';
import type { ExportFileFormat, ExportFileNameConfig, FileNameStyle } from '@/shared/types/bin';
import { SchemaDocsLink } from '@/shared/components/SchemaDocsLink';
import { ExportNotReadyNotice, type ExportNotReady } from './ExportNotReadyNotice';
import { MobileHandoffBanner } from './MobileHandoffBanner';

/** Ordered format options for the selector */
const FORMAT_OPTIONS: readonly ExportFileFormat[] = ['3mf', 'stl', 'step'] as const;

/** Display labels for each format (universal acronyms — not translated) */
const FORMAT_LABELS: Record<ExportFileFormat, string> = {
  stl: 'STL',
  step: 'STEP',
  '3mf': '3MF',
};

export interface ExportDialogProps {
  open: boolean;
  onClose: () => void;

  /** Active export format */
  activeFormat: ExportFileFormat;

  /** Filename configuration */
  fileNameConfig: ExportFileNameConfig;
  onFileNameConfigChange: (config: ExportFileNameConfig) => void;
  /** Resolved filename including extension (e.g. 'gridfinity-baseplate-8x6.stl'). Extension is stripped for display; use displayExtension for the suffix badge. */
  fileName: string;
  /** Display extension, e.g. '.stl' or '.zip' */
  displayExtension: string;

  /** Whether download is possible */
  canExport: boolean;
  /** Whether an export is currently in progress */
  isExporting: boolean;
  /** Trigger the primary download */
  onDownload: () => void;
  /** Override download button label */
  downloadLabel?: string;

  /**
   * Optional determinate export progress. `current`/`total` drive the bar
   * percentage; multi-piece exports leave `label` unset to get the default
   * "piece X of Y" copy, while a single-bin export passes a percentage
   * (`current` 0–100, `total` 100) plus a `label` like "Exporting…".
   */
  exportProgress?: { current: number; total: number; label?: string } | null;

  /** Optional split export banner */
  splitBanner?: {
    message: string;
    checkboxLabel: string;
    checked: boolean;
    onCheckedChange: (v: boolean) => void;
  } | null;

  /**
   * Optional inline warning shown below the split banner. Use for
   * non-interactive heads-ups about how the current configuration will
   * be exported (e.g. "split + multi-color will drop color data").
   */
  warningBanner?: {
    message: string;
    /** What the person can do about it from here. */
    action?: { label: string; hint?: string; onClick: () => void; busy?: boolean };
  } | null;

  /**
   * Optional extra content rendered above the estimates block. Used by
   * the bin designer to show the slicer-filament hand-off preview.
   */
  extras?: ReactNode;

  /**
   * Per-format availability. Disabled formats render greyed-out with the
   * supplied reason as a tooltip and are skipped during arrow-key navigation.
   * Callers gate via this when a format would silently drop data they care
   * about (e.g. STL for a multi-color bin).
   */
  formatStates?: Partial<Record<ExportFileFormat, { disabled?: boolean; reason?: string }>>;

  /** Optional print estimates */
  estimates?: readonly { label: string; value: string }[] | null;
  estimatesTitle?: string;
  estimatesDisclaimer?: string;

  /** Optional secondary download button (e.g. dividers) */
  secondaryDownload?: {
    label: string;
    isExporting: boolean;
    onClick: () => void;
    visible: boolean;
  } | null;

  /**
   * Optional non-mesh export offered alongside the 3D formats — the design's
   * own editable source.
   *
   * Deliberately NOT a fourth format chip: the chips drive the filename
   * extension, the size estimate, the split banner and the multi-color
   * gating, none of which a source file has. For the same reason it is not
   * bound by `canExport` — the source exists before any mesh does, so this
   * stays available while the 3D button is still waiting on geometry.
   */
  sourceDownload?: {
    label: string;
    hint?: string;
    onClick: () => void;
  } | null;

  /** Why the download is off. Shown only while `canExport` is false. */
  notReady?: ExportNotReady | null;

  title?: string;
  /** Section header text */
  sectionTitle?: string;
  /** Section description text */
  sectionDescription?: string;

  /**
   * When true (and `successContent` is provided), the dialog body shows the
   * post-export success view instead of the form. Callers flip this on a
   * successful download and reset it when the dialog re-opens.
   */
  exported?: boolean;
  /** Post-export success view (e.g. a support prompt). */
  successContent?: ReactNode;

  scope?: {
    readonly control: ReactNode;
    readonly content?: ReactNode;
    /** An export runs in `content`, and a click outside must not end it. */
    readonly busy?: boolean;
  } | null;
}

/** Tells a screen reader that the download waits, then that it is there: focus skips a disabled button. */
function DownloadStatus({ waiting, ready }: { waiting: boolean; ready: string }) {
  const t = useTranslation();
  const [waited, setWaited] = useState(waiting);
  if (waiting && !waited) setWaited(true);
  return (
    <p role="status" className="sr-only">
      {waiting ? t('export.preparing') : waited && ready}
    </p>
  );
}

export function ExportDialog({
  open,
  onClose,
  activeFormat,
  fileNameConfig,
  onFileNameConfigChange,
  fileName,
  displayExtension,
  canExport,
  isExporting,
  onDownload,
  downloadLabel,
  exportProgress,
  splitBanner,
  warningBanner,
  extras,
  formatStates,
  estimates,
  estimatesTitle,
  estimatesDisclaimer,
  secondaryDownload,
  sourceDownload,
  notReady,
  title,
  sectionTitle,
  sectionDescription,
  exported,
  successContent,
  scope,
}: ExportDialogProps) {
  const t = useTranslation();
  const customInputRef = useRef<HTMLInputElement>(null);
  const downloadRef = useRef<HTMLButtonElement>(null);

  // A pressed way out leaves the focus on the window until the download turns on.
  useEffect(() => {
    const dialog = downloadRef.current?.closest('[role="dialog"]');
    if (canExport && dialog && document.activeElement === dialog) {
      downloadRef.current?.focus({ preventScroll: true });
    }
  }, [canExport]);

  // The display name (without extension) for the input field
  const fileNameWithoutExt = useMemo(() => {
    const lastDot = fileName.lastIndexOf('.');
    return lastDot > 0 ? fileName.slice(0, lastDot) : fileName;
  }, [fileName]);

  const handleStyleChange = useCallback(
    (style: FileNameStyle) => {
      if (style === 'custom' && fileNameConfig.customName === '') {
        onFileNameConfigChange({ ...fileNameConfig, style, customName: fileNameWithoutExt });
      } else {
        onFileNameConfigChange({ ...fileNameConfig, style });
      }
    },
    [fileNameConfig, onFileNameConfigChange, fileNameWithoutExt]
  );

  const handleFormatChange = useCallback(
    (format: ExportFileFormat) => {
      onFileNameConfigChange({ ...fileNameConfig, format });
    },
    [fileNameConfig, onFileNameConfigChange]
  );

  const handleCustomNameChange = useCallback(
    (value: string) => {
      onFileNameConfigChange({ ...fileNameConfig, customName: value });
    },
    [fileNameConfig, onFileNameConfigChange]
  );

  // Focus custom input when switching to custom mode
  useEffect(() => {
    if (fileNameConfig.style === 'custom' && customInputRef.current) {
      customInputRef.current.focus();
      customInputRef.current.select();
    }
  }, [fileNameConfig.style]);

  const progressPercent =
    exportProgress && exportProgress.total > 0
      ? Math.round((exportProgress.current / exportProgress.total) * 100)
      : undefined;

  const missing = canExport || isExporting ? null : notReady;
  const waiting = missing === 'waiting';
  const blocked = missing === 'waiting' ? null : missing;

  const resolvedDownloadLabel =
    downloadLabel ??
    (isExporting
      ? t('export.exporting')
      : t('export.downloadFormat', { format: activeFormat.toUpperCase() }));

  const head = (
    <>
      <Dialog.Header title={title ?? t('common.export')} closeAriaLabel={t('common.closeDialog')} />
      {scope && !exported && (
        <div className="flex-shrink-0 px-4 pb-3 md:px-[var(--space-2xl)]">{scope.control}</div>
      )}
    </>
  );
  if (scope?.content) {
    return (
      <Dialog.Root open={open} onClose={onClose} dismissable={!scope.busy} size="md">
        {head}
        {scope.content}
      </Dialog.Root>
    );
  }

  return (
    <Dialog.Root open={open} onClose={onClose} size="md">
      {head}
      <Dialog.Body>
        {exported && successContent ? (
          successContent
        ) : (
          <div className="pb-[var(--space-2xl)]">
            {blocked && <ExportNotReadyNotice {...blocked} />}
            {sectionTitle && (
              <h3 className="mb-1 text-sm font-semibold text-content">{sectionTitle}</h3>
            )}
            {sectionDescription && (
              <p className="mb-4 text-xs text-content-secondary">{sectionDescription}</p>
            )}

            <FormatSelector
              activeFormat={activeFormat}
              onChange={handleFormatChange}
              formatLabel={t('export.format')}
              formatStates={formatStates}
            />

            {/* File Name */}
            <div className="mb-4">
              <label className="mb-2 block text-sm font-medium text-content-secondary">
                {t('export.fileName')}
              </label>
              <div className="flex items-center rounded-md border border-stroke-subtle bg-surface">
                {fileNameConfig.style === 'custom' ? (
                  <Input
                    ref={customInputRef}
                    value={fileNameConfig.customName}
                    onChange={(e) => handleCustomNameChange(e.target.value)}
                    // This field sits inside a row that already draws the
                    // border and background, so the component's own chrome is
                    // stripped rather than nested inside it.
                    wrapperClassName="min-w-0 flex-1 border-0 bg-transparent focus-within:ring-0"
                    placeholder={t('export.filenamePlaceholder')}
                    aria-label={t('export.customFileName')}
                    maxLength={128}
                  />
                ) : (
                  <span
                    className="flex-1 cursor-text truncate px-3 py-2 text-sm text-content"
                    onClick={() => handleStyleChange('custom')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') handleStyleChange('custom');
                    }}
                    role="button"
                    tabIndex={0}
                    aria-label={t('export.customFileName')}
                  >
                    {fileNameWithoutExt}
                  </span>
                )}
                <span className="shrink-0 border-l border-stroke-subtle px-2 py-2 text-sm text-content-tertiary">
                  {displayExtension}
                </span>
              </div>
              <div className="mt-2 flex gap-2">
                <NameStyleButton
                  active={fileNameConfig.style === 'descriptive'}
                  onClick={() => handleStyleChange('descriptive')}
                  label={t('export.nameStyle.descriptive')}
                />
                <NameStyleButton
                  active={fileNameConfig.style === 'compact'}
                  onClick={() => handleStyleChange('compact')}
                  label={t('export.nameStyle.compact')}
                />
                <NameStyleButton
                  active={fileNameConfig.style === 'custom'}
                  onClick={() => handleStyleChange('custom')}
                  label={t('export.nameStyle.custom')}
                />
              </div>
            </div>

            {/* Split Export Banner */}
            {splitBanner && (
              <div className="mb-4 rounded-lg border border-warning bg-warning-muted p-3">
                <p className="mb-2 text-xs text-warning">{splitBanner.message}</p>
                {/* The label span is restyled from here because Checkbox renders it
                    with the standard content colour, and this one sits inside a
                    warning banner whose copy is all `text-warning`. */}
                <Checkbox
                  className="[&>span]:font-medium [&>span]:text-warning"
                  checked={splitBanner.checked}
                  onChange={splitBanner.onCheckedChange}
                  label={splitBanner.checkboxLabel}
                />
              </div>
            )}

            {warningBanner && (
              <div className="mb-4 rounded-lg border border-warning bg-warning-muted p-3">
                <p className="text-xs text-warning">{warningBanner.message}</p>
                {warningBanner.action && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={warningBanner.action.onClick}
                      loading={warningBanner.action.busy}
                    >
                      {warningBanner.action.label}
                    </Button>
                    {warningBanner.action.hint && (
                      <span className="text-xs text-content-secondary">
                        {warningBanner.action.hint}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {extras}

            {/* Export Progress. Determinate when `exportProgress` is supplied;
                otherwise an indeterminate bar covers single async exports (e.g.
                the connector fit sample) so the dialog always shows progress. */}
            {(exportProgress || isExporting) && (
              <div className="mb-4">
                <div className="mb-1.5 text-xs text-content-secondary">
                  {exportProgress
                    ? (exportProgress.label ??
                      t('export.progressLabel', {
                        current: exportProgress.current,
                        total: exportProgress.total,
                      }))
                    : t('export.exporting')}
                </div>
                <ProgressBar
                  value={progressPercent}
                  size="sm"
                  label={
                    exportProgress
                      ? (exportProgress.label ??
                        t('export.progressLabel', {
                          current: exportProgress.current,
                          total: exportProgress.total,
                        }))
                      : t('export.exporting')
                  }
                />
              </div>
            )}

            {/* Print Estimates */}
            {estimates && estimates.length > 0 && (
              <div className="mb-5 rounded-lg border border-stroke-subtle bg-surface p-3">
                {estimatesTitle && (
                  <SubHeader as="h3" className="mb-2">
                    {estimatesTitle}
                  </SubHeader>
                )}
                <div className="grid grid-cols-2 gap-y-1.5 text-sm">
                  {estimates.map((est) => (
                    <EstimateRow key={est.label} label={est.label} value={est.value} />
                  ))}
                </div>
                {estimatesDisclaimer && (
                  <p className="mt-2 text-micro text-content-disabled">{estimatesDisclaimer}</p>
                )}
              </div>
            )}

            <DownloadStatus waiting={waiting} ready={canExport ? resolvedDownloadLabel : ''} />
            {/* Primary Download Button */}
            <Button
              ref={downloadRef}
              variant="primary"
              fullWidth
              onClick={onDownload}
              disabled={!canExport}
              loading={isExporting || waiting}
            >
              {waiting ? t('export.preparing') : resolvedDownloadLabel}
            </Button>

            {/* Secondary Download Button */}
            {secondaryDownload?.visible && (
              <Button
                variant="secondary"
                fullWidth
                className="mt-2"
                onClick={secondaryDownload.onClick}
                disabled={isExporting}
                loading={secondaryDownload.isExporting}
              >
                {secondaryDownload.label}
              </Button>
            )}

            {sourceDownload && (
              <div className="mt-3 border-t border-stroke-subtle pt-3 text-center">
                <Button
                  variant="ghost"
                  onClick={sourceDownload.onClick}
                  className="text-xs text-content-secondary underline-offset-2 hover:underline"
                >
                  {sourceDownload.label}
                </Button>
                {sourceDownload.hint && (
                  <p className="mt-0.5 text-micro text-content-tertiary">{sourceDownload.hint}</p>
                )}
                <SchemaDocsLink className="mt-1 inline-block text-micro" />
              </div>
            )}

            <MobileHandoffBanner />
          </div>
        )}
      </Dialog.Body>
    </Dialog.Root>
  );
}
function FormatSelector({
  activeFormat,
  onChange,
  formatLabel,
  formatStates,
}: {
  activeFormat: ExportFileFormat;
  onChange: (format: ExportFileFormat) => void;
  formatLabel: string;
  formatStates?: Partial<Record<ExportFileFormat, { disabled?: boolean; reason?: string }>>;
}) {
  const groupRef = useRef<HTMLDivElement>(null);

  const isDisabled = useCallback(
    (fmt: ExportFileFormat) => formatStates?.[fmt]?.disabled === true,
    [formatStates]
  );

  // Pick the next enabled index when arrow-stepping. Returns currentIndex if
  // no other format is enabled (no-op rather than focus-trap escape).
  const findNextEnabled = useCallback(
    (from: number, dir: 1 | -1): number => {
      for (let i = 1; i <= FORMAT_OPTIONS.length; i++) {
        const idx = (from + dir * i + FORMAT_OPTIONS.length) % FORMAT_OPTIONS.length;
        if (!isDisabled(FORMAT_OPTIONS[idx])) return idx;
      }
      return from;
    },
    [isDisabled]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const currentIndex = FORMAT_OPTIONS.indexOf(activeFormat);
      let nextIndex: number;

      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        nextIndex = findNextEnabled(currentIndex, 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        nextIndex = findNextEnabled(currentIndex, -1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        nextIndex = findNextEnabled(-1, 1);
      } else if (e.key === 'End') {
        e.preventDefault();
        nextIndex = findNextEnabled(FORMAT_OPTIONS.length, -1);
      } else {
        return;
      }

      if (nextIndex === currentIndex) return;
      onChange(FORMAT_OPTIONS[nextIndex]);
      const buttons = groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
      buttons?.[nextIndex]?.focus();
    },
    [activeFormat, onChange, findNextEnabled]
  );

  return (
    <div className="mb-4">
      <label className="mb-2 block text-sm font-medium text-content-secondary">{formatLabel}</label>
      <div
        ref={groupRef}
        className="flex gap-2"
        role="radiogroup"
        aria-label={formatLabel}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
      >
        {FORMAT_OPTIONS.map((fmt) => {
          const isActive = fmt === activeFormat;
          const disabled = isDisabled(fmt);
          const reason = formatStates?.[fmt]?.reason;
          return (
            <Button
              key={fmt}
              variant="ghost"
              type="button"
              role="radio"
              tabIndex={isActive ? 0 : -1}
              aria-checked={isActive}
              aria-disabled={disabled || undefined}
              onClick={() => {
                if (!disabled) onChange(fmt);
              }}
              title={disabled ? reason : undefined}
              className={`rounded-md px-4 py-2.5 text-sm font-semibold ${
                disabled
                  ? 'cursor-not-allowed aria-disabled:pointer-events-auto bg-surface text-content-disabled opacity-50'
                  : isActive
                    ? 'bg-accent-muted text-accent hover:bg-accent-muted hover:text-accent'
                    : 'bg-surface text-content-secondary hover:bg-surface-hover'
              }`}
            >
              {FORMAT_LABELS[fmt]}
            </Button>
          );
        })}
      </div>
    </div>
  );
}

function NameStyleButton({
  active,
  onClick,
  label,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <Button
      variant="ghost"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-md px-3 py-2 text-xs font-medium ${
        active
          ? 'bg-accent-muted text-accent hover:bg-accent-muted hover:text-accent'
          : 'bg-surface text-content-secondary hover:bg-surface-hover'
      }`}
    >
      {label}
    </Button>
  );
}

function EstimateRow({ label, value }: { label: string; value: string }) {
  return (
    <>
      <span className="text-content-tertiary">{label}</span>
      <span className="font-medium text-content">{value}</span>
    </>
  );
}
