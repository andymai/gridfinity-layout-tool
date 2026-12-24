import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import type { ClipboardEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Button, InfoIcon, Input, PlusIcon, XIcon } from '@/design-system';
import { useSettingsStore } from '@/core/store';
import { useTranslation } from '@/i18n';
import { TEXT_MAX_LENGTH } from '@/shared/types/bin';
import { LABEL_LIST_MAX_LINES, labelListSlots, normalizeLabelList } from '@/shared/utils/labelList';
import { sameJson } from '@/shared/utils/stableJson';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import {
  labelListLineKey,
  setLabelListPreviewLine,
  useLabelListPreviewStore,
} from '@/features/bin-designer/store/labelListPreview';

function copyLines(lines: readonly (readonly string[])[] | undefined): string[][] {
  return lines?.map((line) => line.slice()) ?? [];
}

function parsePaste(text: string): string[][] {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\n$/, '')
    .split('\n')
    .map((line) => line.split('\t'));
}

export function LabelListTable() {
  const t = useTranslation();
  const tableId = useId();
  const { params, epoch, setLabelList } = useDesignerStore(
    useShallow((s) => ({
      params: s.params,
      epoch: s.generation.epoch,
      setLabelList: s.setLabelList,
    }))
  );
  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);
  const { reportEpoch, reports } = useLabelListPreviewStore(
    useShallow((s) => ({ reportEpoch: s.reportEpoch, reports: s.reports }))
  );
  const slots = useMemo(() => labelListSlots(params, nozzleSizeMm), [params, nozzleSizeMm]);
  const stored = params.labelList;

  const [rows, setRows] = useState<string[][]>(() => copyLines(stored));
  const [synced, setSynced] = useState(stored);
  const [selected, setSelected] = useState<number | null>(null);
  const [leftOut, setLeftOut] = useState(0);
  const [restored, setRestored] = useState<{ line: string[] | null } | null>(null);

  if (stored !== synced) {
    setSynced(stored);
    if (!sameJson(normalizeLabelList(rows) ?? null, stored ?? null)) {
      const next = copyLines(stored);
      const keep = selected !== null && selected < next.length ? selected : null;
      setRows(next);
      setSelected(keep);
      setRestored({ line: keep === null ? null : next[keep] });
    }
  }

  useEffect(() => {
    if (restored) setLabelListPreviewLine(restored.line);
  }, [restored]);

  useEffect(() => () => setLabelListPreviewLine(null), []);

  const commit = useCallback(
    (next: string[][], previewRow: number | null) => {
      const filled = next.filter((line) => line.some((text) => text.trim() !== '')).length;
      const kept = normalizeLabelList(next) ?? [];
      const dropped = filled - kept.length;
      const lines = dropped > 0 ? copyLines(kept) : next;
      const row = previewRow !== null && previewRow < lines.length ? previewRow : null;
      if (dropped > 0) {
        setLeftOut(dropped);
        setSelected(row);
      }
      setRows(lines);
      setLabelList(lines);
      setLabelListPreviewLine(row === null ? null : lines[row]);
    },
    [setLabelList]
  );

  const select = (row: number) => {
    setSelected(row);
    setLabelListPreviewLine(rows[row] ?? null);
  };

  const editCell = (row: number, col: number, value: string) => {
    const next = rows.map((line) => line.slice());
    while (next[row].length <= col) next[row].push('');
    next[row][col] = value;
    setRows(next);
  };

  const pasteCells = (row: number, col: number, event: ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData('text/plain');
    if (!/[\t\n]/.test(text)) return;
    event.preventDefault();
    const next = rows.map((line) => line.slice());
    parsePaste(text).forEach((cells, i) => {
      const at = row + i;
      while (next.length <= at) next.push([]);
      cells.forEach((value, j) => {
        const target = col + j;
        if (target >= slots.indices.length) return;
        while (next[at].length <= target) next[at].push('');
        next[at][target] = value.slice(0, TEXT_MAX_LENGTH);
      });
    });
    setLeftOut(0);
    commit(next, row);
  };

  if (!params.label.enabled || slots.indices.length === 0) {
    return (
      <p className="flex items-start gap-1 text-xs text-content-tertiary">
        <InfoIcon size="xs" className="mt-0.5 shrink-0" />
        <span>
          {t(
            params.label.enabled
              ? 'binDesigner.labelList.offNoHosts'
              : 'binDesigner.labelList.offNoTabs'
          )}
        </span>
      </p>
    );
  }

  const columnNumber = (k: number): number =>
    slots.scope === 'row' ? slots.indices[k] + 1 : k + 1;
  const overflowAt = (line: readonly string[], k: number) =>
    reportEpoch === epoch
      ? reports[labelListLineKey(line)]?.find(
          (o) => o.scope === slots.scope && o.index === slots.indices[k]
        )
      : undefined;

  return (
    <div className="space-y-2">
      <p className="text-xs text-content-tertiary">{t('binDesigner.labelList.hint')}</p>
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-1 text-xs">
            <thead>
              <tr>
                <th scope="col" className="w-6 text-right font-normal text-content-tertiary">
                  <span className="sr-only">{t('binDesigner.labelList.line')}</span>
                </th>
                {slots.indices.map((index, k) => (
                  <th
                    key={index}
                    scope="col"
                    className="text-left font-normal tabular-nums text-content-tertiary"
                  >
                    {columnNumber(k)}
                  </th>
                ))}
                <th scope="col" className="w-6">
                  <span className="sr-only">{t('binDesigner.labelList.remove')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((line, r) => (
                <tr key={r} className={selected === r ? 'bg-accent-muted' : undefined}>
                  <th
                    scope="row"
                    className="text-right font-normal tabular-nums text-content-tertiary"
                  >
                    {r + 1}
                  </th>
                  {slots.indices.map((index, k) => {
                    const overflow = overflowAt(line, k);
                    const messageId = `${tableId}-${r}-${k}`;
                    return (
                      <td key={index} className="min-w-24 align-top">
                        <Input
                          size="sm"
                          value={line[k] ?? ''}
                          maxLength={TEXT_MAX_LENGTH}
                          error={overflow !== undefined}
                          aria-invalid={overflow !== undefined}
                          aria-describedby={overflow ? messageId : undefined}
                          aria-label={t('binDesigner.labelList.cellAria', {
                            line: r + 1,
                            n: columnNumber(k),
                          })}
                          onFocus={() => select(r)}
                          onChange={(e) => editCell(r, k, e.target.value)}
                          onBlur={() => commit(rows, selected)}
                          onPaste={(e) => pasteCells(r, k, e)}
                        />
                        {overflow && (
                          <p id={messageId} className="mt-0.5 text-label leading-snug text-error">
                            {t(
                              overflow.tooShort
                                ? 'binDesigner.labelTextTooShort'
                                : 'binDesigner.labelTextTooLong'
                            )}
                          </p>
                        )}
                      </td>
                    );
                  })}
                  <td className="align-top">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setSelected(null);
                        commit(
                          rows.filter((_, i) => i !== r),
                          null
                        );
                      }}
                      aria-label={t('binDesigner.labelList.removeLine', { line: r + 1 })}
                      className="px-1 text-content-tertiary hover:text-content"
                    >
                      <XIcon size="xs" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {leftOut > 0 && (
        <p role="status" className="text-xs text-warning">
          {t('binDesigner.labelList.leftOut', { count: leftOut, max: LABEL_LIST_MAX_LINES })}
        </p>
      )}
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={rows.length >= LABEL_LIST_MAX_LINES}
        onClick={() => {
          setRows([...rows.map((line) => line.slice()), []]);
          setSelected(rows.length);
        }}
      >
        <PlusIcon size="xs" />
        {t('binDesigner.labelList.addLine')}
      </Button>
    </div>
  );
}
