import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Dialog } from '@/design-system';
import { useToastStore } from '@/core/store';
import { resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import type { BatchRequest } from '@/features/bin-designer/batchExport/useBatchExport';
import type { BatchExportResult } from '@/features/bin-designer/batchExport/runBatchExport';
import { DEFAULT_EXPORT_FILE_NAME_CONFIG } from '@/features/bin-designer/utils/fileNaming';
import type { ExportNotReady } from '@/shared/components/ExportDialog';
import { SizeSetExport } from './SizeSetExport';
import { startRanges } from './sizeChoice';
import type { SizeChoice } from './sizeChoice';

const done: BatchExportResult = {
  file: null,
  failed: [],
  faulty: [],
  plateCount: 0,
  oversize: [],
};

function show(
  params: BinParams = DEFAULT_BIN_PARAMS,
  result: BatchExportResult | Promise<BatchExportResult> = done,
  notReady: ExportNotReady | null = null,
  start: SizeChoice = { ranges: startRanges(params), flipped: new Set() }
) {
  const run = vi.fn(async (_request: BatchRequest) => result);
  const onClose = vi.fn();
  const onExported = vi.fn();
  const downloadAnyway = vi.fn();
  let shown = params;
  const view = (choice: SizeChoice, onChoiceChange: (next: SizeChoice) => void) => (
    <Dialog.Root open onClose={vi.fn()}>
      <SizeSetExport
        params={shown}
        designName="Spice rack"
        naming={DEFAULT_EXPORT_FILE_NAME_CONFIG}
        choice={choice}
        run={{ progress: null, start: run, downloadAnyway, cancel: vi.fn() }}
        notReady={notReady}
        onChoiceChange={onChoiceChange}
        onExported={onExported}
        onClose={onClose}
      />
    </Dialog.Root>
  );
  let choice = start;
  const change = (next: SizeChoice): void => {
    choice = next;
    rerender(view(choice, change));
  };
  const { rerender } = render(view(choice, change));
  const edit = (next: BinParams): void => {
    shown = next;
    rerender(view(choice, change));
  };
  return { start: run, onClose, onExported, downloadAnyway, edit };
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
    const { start, onClose, onExported } = show();
    fireEvent.click(screen.getByRole('button', { name: '3 × 1' }));
    expect(screen.getByText('7 bins')).toBeInTheDocument();
    await download();
    const [request] = start.mock.calls[0];
    expect(request.jobs.map(({ fileStem }) => fileStem)).toContain('Spice rack_3x1x3');
    expect(request.jobs).toHaveLength(7);
    expect(request.baseName).toMatch(/^Spice rack-sizes-\d{4}-\d{2}-\d{2}$/);
    expect(onExported).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
    expect(useToastStore.getState().toasts.at(-1)?.message).toBe('Exported 7 bins');
  });

  it('names the sizes that failed and stays open', async () => {
    const failed = [{ id: '1×1×3u', name: '1×1×3u', error: new Error('kernel') }];
    const { onClose, onExported } = show(DEFAULT_BIN_PARAMS, { ...done, failed });
    await download();
    expect(screen.getByText('1 size could not be built: 1×1×3u')).toBeInTheDocument();
    expect(onExported).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('holds the download while a size has a fault, until the person accepts it', async () => {
    const faulty = ['1×1×3u'];
    const { onClose, onExported, downloadAnyway, start } = show(DEFAULT_BIN_PARAMS, {
      ...done,
      faulty,
    });
    await download();
    expect(screen.getByText(/print wrong: 1×1×3u\./)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Download anyway' }));
    const [request] = start.mock.calls[0];
    expect(downloadAnyway).toHaveBeenCalledWith(expect.objectContaining({ request }));
    expect(onExported).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('names a failed size beside a held download, and forgets both when the sizes change', async () => {
    const failed = [{ id: '1×2×3u', name: '1×2×3u', error: new Error('kernel') }];
    show(DEFAULT_BIN_PARAMS, { ...done, failed, faulty: ['1×1×3u'] });
    await download();
    expect(screen.getByText('1 size could not be built: 1×2×3u')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '3 × 1' }));
    expect(screen.queryByRole('button', { name: 'Download anyway' })).not.toBeInTheDocument();
  });

  it('drops a held download when the design changes, also when the edit is undone', async () => {
    const { edit } = show(DEFAULT_BIN_PARAMS, { ...done, faulty: ['1×1×3u'] });
    await download();
    expect(screen.getByRole('button', { name: 'Download anyway' })).toBeInTheDocument();
    edit({ ...DEFAULT_BIN_PARAMS, height: DEFAULT_BIN_PARAMS.height + 1 });
    edit(DEFAULT_BIN_PARAMS);
    expect(screen.queryByRole('button', { name: 'Download anyway' })).not.toBeInTheDocument();
  });

  it('says that the design changed while the sizes built, until the next export', async () => {
    let finish = (_result: BatchExportResult): void => undefined;
    const ending = new Promise<BatchExportResult>((resolve) => {
      finish = resolve;
    });
    const { edit, start, onClose } = show(DEFAULT_BIN_PARAMS, ending);
    const changed = 'The design changed, so nothing was downloaded. Export it again.';
    await download();
    edit({ ...DEFAULT_BIN_PARAMS, height: DEFAULT_BIN_PARAMS.height + 1 });
    expect(screen.queryByText(changed)).not.toBeInTheDocument();
    const failed = [{ id: '1×2×3u', name: '1×2×3u', error: new Error('kernel') }];
    await act(async () => finish({ ...done, failed, faulty: ['1×1×3u'] }));
    expect(screen.getByText(changed)).toBeInTheDocument();
    expect(screen.queryByText(/could not be built/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download anyway' })).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    start.mockResolvedValue(done);
    await download();
    expect(screen.queryByText(changed)).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('says that the design changed when it drops a warning, until the sizes change', async () => {
    const { edit } = show(DEFAULT_BIN_PARAMS, { ...done, faulty: ['1×1×3u'] });
    await download();
    edit({ ...DEFAULT_BIN_PARAMS, height: DEFAULT_BIN_PARAMS.height + 1 });
    expect(screen.getByText(/^The design changed/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '3 × 1' }));
    expect(screen.queryByText(/^The design changed/)).not.toBeInTheDocument();
  });

  it('says that the design changed also when the new design has no size to export', async () => {
    const one = { from: 1, to: 1, step: 1 };
    const { height } = DEFAULT_BIN_PARAMS;
    const { edit } = show(DEFAULT_BIN_PARAMS, { ...done, faulty: ['1×1×3u'] }, null, {
      ranges: { width: one, depth: one, height: { from: height, to: height, step: 1 } },
      flipped: new Set(),
    });
    await download();
    const wide: Cutout = {
      id: 'wide',
      shape: 'circle',
      x: 50,
      y: 5,
      width: 10,
      depth: 10,
      cutDepth: 2,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
    };
    edit({ ...DEFAULT_BIN_PARAMS, style: 'solid', cutouts: [wide] });
    expect(screen.getByText(/^The design changed.*Click a size to add it\.$/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Download/ })).toBeDisabled();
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

  it('names each size that it cannot build, with the reason', () => {
    // A 1u interior is 39.1 mm wide, and this pocket reaches 60 mm from its left wall.
    const wide: Cutout = {
      id: 'wide',
      shape: 'circle',
      x: 50,
      y: 5,
      width: 10,
      depth: 10,
      cutDepth: 2,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
    };
    show({ ...DEFAULT_BIN_PARAMS, style: 'solid', cutouts: [wide] });
    const { height } = DEFAULT_BIN_PARAMS;
    expect(
      screen.getByText(
        `A cutout, insert or raised shape does not fit at 1×1×${height}u, 1×2×${height}u, 1×3×${height}u.`
      )
    ).toBeInTheDocument();
  });

  it('counts one height for a base-only design', () => {
    const tile = { ...DEFAULT_BIN_PARAMS, base: { ...DEFAULT_BIN_PARAMS.base, tile: true } };
    const many = { from: 1, to: 10, step: 0.5 };
    show(tile, done, null, {
      ranges: { width: many, depth: many, height: { from: 2, to: 20, step: 1 } },
      flipped: new Set(),
    });
    expect(screen.queryByText(/These ranges make/)).not.toBeInTheDocument();
    expect(screen.getByRole('toolbar')).toBeInTheDocument();
  });

  it('says what keeps the sizes from building, with the way out', () => {
    const apply = vi.fn();
    show(DEFAULT_BIN_PARAMS, done, {
      message: 'Not applied yet',
      actions: [{ label: 'Apply', onClick: apply }],
    });
    expect(screen.getByText('Not applied yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Download/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(apply).toHaveBeenCalledOnce();
  });

  it('waits with no notice for a build that ends by itself', () => {
    show(DEFAULT_BIN_PARAMS, done, 'waiting');
    expect(screen.getByText('Getting the 3D model ready...')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Download/ })).toBeDisabled();
  });
});
