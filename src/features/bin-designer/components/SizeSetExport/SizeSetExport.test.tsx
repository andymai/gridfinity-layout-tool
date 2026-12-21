import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Dialog } from '@/design-system';
import { useToastStore } from '@/core/store';
import { resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams } from '@/features/bin-designer/types';
import type { BatchRequest } from '@/features/bin-designer/batchExport/useBatchExport';
import type { BatchExportResult } from '@/features/bin-designer/batchExport/runBatchExport';
import { DEFAULT_EXPORT_FILE_NAME_CONFIG } from '@/features/bin-designer/utils/fileNaming';
import { SizeSetExport } from './SizeSetExport';
import { startRanges } from './sizeChoice';
import type { SizeChoice } from './sizeChoice';

const done: BatchExportResult = { file: null, failed: [], plateCount: 0, oversize: [] };

function show(
  params: BinParams = DEFAULT_BIN_PARAMS,
  result: BatchExportResult = done,
  previewActive = false
) {
  const start = vi.fn(async (_request: BatchRequest) => result);
  const onClose = vi.fn();
  const view = (choice: SizeChoice, onChoiceChange: (next: SizeChoice) => void) => (
    <Dialog.Root open onClose={vi.fn()}>
      <SizeSetExport
        params={params}
        designName="Spice rack"
        naming={DEFAULT_EXPORT_FILE_NAME_CONFIG}
        choice={choice}
        run={{ progress: null, start, cancel: vi.fn() }}
        previewActive={previewActive}
        onChoiceChange={onChoiceChange}
        onClose={onClose}
      />
    </Dialog.Root>
  );
  let choice: SizeChoice = { ranges: startRanges(params), flipped: new Set() };
  const { rerender } = render(
    view(choice, function change(next) {
      choice = next;
      rerender(view(choice, change));
    })
  );
  return { start, onClose };
}

const download = async (): Promise<void> => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /^Download/ }));
  });
};

describe('SizeSetExport', () => {
  beforeEach(() => {
    resetAllStores();
  });

  it('starts from the sizes up to the open design, without the turned copies', () => {
    show();
    expect(screen.getByText('6 bins')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '2 × 1' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText(/A turned copy is the same bin/)).toBeInTheDocument();
  });

  it('exports every size that is on, each with its size in the name', async () => {
    const { start, onClose } = show();
    fireEvent.click(screen.getByRole('button', { name: '3 × 1' }));
    expect(screen.getByText('7 bins')).toBeInTheDocument();
    await download();
    const [request] = start.mock.calls[0];
    expect(request.jobs.map(({ fileStem }) => fileStem)).toContain('Spice rack_3x1x3');
    expect(request.jobs).toHaveLength(7);
    expect(request.baseName).toMatch(/^Spice rack-sizes-\d{4}-\d{2}-\d{2}$/);
    expect(onClose).toHaveBeenCalledOnce();
    expect(useToastStore.getState().toasts.at(-1)?.message).toBe('Exported 7 bins');
  });

  it('names the sizes that failed and stays open', async () => {
    const failed = [{ id: '1×1×3u', name: '1×1×3u', error: new Error('kernel') }];
    const { onClose } = show(DEFAULT_BIN_PARAMS, { ...done, failed });
    await download();
    expect(screen.getByText('1 size could not be built: 1×1×3u')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('stops ranges that make too many sizes before it plans them', () => {
    show();
    for (const [field, row, value] of [
      ['To', 0, '50'],
      ['Step', 0, '0.5'],
      ['To', 1, '50'],
      ['Step', 1, '0.5'],
    ] as const) {
      const input = screen.getAllByRole('spinbutton', { name: field })[row];
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value } });
      fireEvent.keyDown(input, { key: 'Enter' });
    }
    expect(screen.getByText(/These ranges make 9801 sizes/)).toBeInTheDocument();
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Download/ })).toBeDisabled();
  });

  it('waits for a proposal on the canvas to end', () => {
    show(DEFAULT_BIN_PARAMS, done, true);
    expect(screen.getByText('Apply or discard the preview first')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Download/ })).toBeDisabled();
  });
});
