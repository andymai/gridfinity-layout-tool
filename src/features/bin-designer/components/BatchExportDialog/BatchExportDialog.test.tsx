import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { unzipSync } from 'fflate';
import { ok } from '@/core/result';
import { designId } from '@/core/types';
import { useToastStore } from '@/core/store/toast';
import type * as bridgeModule from '@/shared/generation/bridge';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams, SavedDesign } from '@/features/bin-designer/types';
import { boxStl } from '@/test/meshFixtures';
import { resetAllStores } from '@/test/testUtils';
import { BatchExportDialog } from './BatchExportDialog';

const { deliver, build, listDesigns, downloadJson, settle } = vi.hoisted(() => ({
  settle: vi.fn(() => Promise.resolve(true)),
  deliver: vi.fn((_blob: Blob, _name: string) => Promise.resolve(true)),
  build: vi.fn(),
  listDesigns: vi.fn(),
  downloadJson: vi.fn(),
}));
vi.mock('@/shared/exportDestination/deliverExport', () => ({ deliverExport: deliver }));
vi.mock('@/shared/exportDestination/exportFolder', () => ({ primeExportFolder: vi.fn() }));
vi.mock('@/features/bin-designer/storage/DesignerStorage', () => ({ listDesigns }));
vi.mock('@/features/bin-designer/hooks/designSaveGate', () => ({ settleDesignSaves: settle }));
vi.mock('@/features/bin-designer/utils/designJson', () => ({ downloadDesignAsFile: downloadJson }));
vi.mock('@/shared/generation/bridge', async (original) => ({
  ...(await original<typeof bridgeModule>()),
  workerPoolManager: {
    acquire: () =>
      Promise.resolve({
        onEachWorker: (work: (bridge: unknown) => Promise<void>) => work({ exportCombined: build }),
      }),
    release: vi.fn(),
  },
}));

const STL = boxStl();

const design = (name: string, over: Partial<BinParams> = {}): SavedDesign => ({
  id: designId(name.toLowerCase()),
  name,
  params: { ...DEFAULT_BIN_PARAMS, ...over },
  thumbnail: null,
  exportFileNameConfig: null,
  createdAt: '2026-01-20T10:00:00.000Z',
  updatedAt: '2026-01-20T10:00:00.000Z',
});

const onClose = vi.fn();
const onExported = vi.fn();
async function open(...designs: SavedDesign[]): Promise<void> {
  listDesigns.mockResolvedValue(ok(designs));
  const ids = designs.map(({ id }) => id);
  render(<BatchExportDialog designIds={ids} onClose={onClose} onExported={onExported} />);
  await screen.findByText(designs[0].name);
}
const pick = (name: string): void => {
  fireEvent.click(screen.getByRole('radio', { name }));
};
const download = (format: string): HTMLElement =>
  screen.getByRole('button', { name: `Download ${format}` });
const row = (name: string): ReturnType<typeof within> => {
  const item = screen.getByText(name).closest('li');
  if (!item) throw new Error(`no row for ${name}`);
  return within(item);
};
const toasts = (): string[] => useToastStore.getState().toasts.map(({ message }) => message);

describe('BatchExportDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // The Blob of jsdom has no stream to compress.
    vi.stubGlobal('CompressionStream', undefined);
    resetAllStores();
    useToastStore.setState({ toasts: [] });
    build.mockResolvedValue({ pieces: [{ data: STL, label: 'bin' }] });
    downloadJson.mockResolvedValue(ok(undefined));
  });

  afterEach(() => vi.unstubAllGlobals());

  it('puts one file for each design into one download', async () => {
    await open(design('Pegs'), design('Jars', { width: 3 }));
    expect(screen.getByText(/^About \d+ s, \d+ MB$/)).toBeInTheDocument();
    fireEvent.click(download('STL'));
    await waitFor(() => expect(onExported).toHaveBeenCalledTimes(1));

    const [blob, fileName] = deliver.mock.calls[0];
    expect(fileName).toMatch(/^gridfinity-designs-\d{4}-\d\d-\d\d\.zip$/);
    const files = Object.keys(unzipSync(new Uint8Array(await blob.arrayBuffer())));
    expect(files).toHaveLength(2);
    expect(files.some((file) => file.startsWith('Pegs_'))).toBe(true);
    expect(toasts()).toEqual(['Exported 2 designs']);
  });

  it('exports the others when one design fails, and shows which one', async () => {
    build.mockImplementation((params: BinParams) =>
      params.width === 3
        ? Promise.reject(Object.assign(new Error('bad'), { code: 'INVALID_PARAMS' }))
        : Promise.resolve({ pieces: [{ data: STL, label: 'bin' }] })
    );
    await open(design('Pegs'), design('Jars', { width: 3 }));
    fireEvent.click(download('STL'));

    expect(await screen.findByText('Exported 1 of 2 designs')).toBeInTheDocument();
    expect(row('Jars').getByText('This design could not be built')).toBeInTheDocument();
    expect(row('Pegs').queryByText('This design could not be built')).toBeNull();
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(onExported).not.toHaveBeenCalled();
  });

  describe('with a fault in the mesh of one design', () => {
    const warning = (): HTMLElement | null => screen.queryByText(/print wrong: Jars\./);

    beforeEach(async () => {
      build.mockImplementation(({ width }: BinParams) =>
        Promise.resolve({ pieces: [{ data: boxStl({ open: width === 3 }), label: 'bin' }] })
      );
      await open(design('Pegs'), design('Jars', { width: 3 }));
    });

    it('names the design, and gives all files with Download anyway', async () => {
      fireEvent.click(download('STL'));
      await waitFor(() => expect(warning()).toBeInTheDocument());
      expect(deliver).not.toHaveBeenCalled();
      expect(onExported).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: 'Download anyway' }));
      expect(deliver).toHaveBeenCalledTimes(1);
      const files = unzipSync(new Uint8Array(await deliver.mock.calls[0][0].arrayBuffer()));
      expect(Object.keys(files)).toHaveLength(2);
      expect(onExported).toHaveBeenCalledTimes(1);
      expect(build).toHaveBeenCalledTimes(2);
    });

    it('also shows a design that could not be built', async () => {
      const faulty = { pieces: [{ data: boxStl({ open: true }), label: 'bin' }] };
      const error = Object.assign(new Error('bad'), { code: 'INVALID_PARAMS' });
      build.mockResolvedValueOnce(faulty).mockRejectedValueOnce(error);
      fireEvent.click(download('STL'));
      expect(await screen.findByText('This design could not be built')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Download anyway' })).toBeInTheDocument();
      expect(deliver).not.toHaveBeenCalled();
    });

    it('forgets the held download when the format changes, and tests no STEP file', async () => {
      fireEvent.click(download('STL'));
      await waitFor(() => expect(warning()).toBeInTheDocument());
      pick('STEP');
      expect(warning()).not.toBeInTheDocument();
      fireEvent.click(download('STEP'));
      await waitFor(() => expect(onExported).toHaveBeenCalledTimes(1));
      expect(deliver).toHaveBeenCalledTimes(1);
    });
  });

  it('delivers nothing after Cancel', async () => {
    let finish: (value: unknown) => void = () => undefined;
    build.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await open(design('Pegs'), design('Jars'));
    fireEvent.click(download('STL'));
    expect(await screen.findByText('0 of 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(download('STL')).toBeEnabled();
    finish({ pieces: [{ data: STL, label: 'bin' }] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(build).toHaveBeenCalledTimes(1);
    expect(deliver).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('saves one JSON file for each design', async () => {
    await open(design('Pegs'), design('Jars'));
    pick('JSON');
    fireEvent.click(download('JSON'));
    await waitFor(() => expect(onExported).toHaveBeenCalledTimes(1));
    expect(downloadJson.mock.calls.map(([name]: unknown[]) => name)).toEqual(['Pegs', 'Jars']);
    expect(deliver).not.toHaveBeenCalled();
  });

  it('says how many pieces a design prints in, and why one stays out', async () => {
    const small = { ...DEFAULT_BIN_PARAMS.compartments, cols: 12, rows: 1 };
    const cells = Array.from({ length: 12 }, (_, i) => i);
    await open(
      design('Long', { width: 9 }),
      design('Tight', { width: 1, compartments: { ...small, cells } })
    );
    expect(row('Long').getByText(/^2 pieces/)).toBeInTheDocument();
    expect(row('Tight').getByText('The compartments are too small')).toBeInTheDocument();
  });

  it('starts at 3MF for a design with colors, and warns about the other formats', async () => {
    const colors = { ...DEFAULT_BIN_PARAMS.featureColors, enabled: true, body: '#ff0000' };
    await open(design('Pegs', { featureColors: colors }), design('Jars'));
    expect(screen.getByRole('radio', { name: '3MF' })).toBeChecked();
    pick('STL');
    expect(screen.getByText('Only 3MF keeps the colors.')).toBeInTheDocument();
  });

  it('starts at the format that opened it, such as from Ask AI', async () => {
    listDesigns.mockResolvedValue(ok([design('Pegs')]));
    render(
      <BatchExportDialog
        designIds={[designId('pegs')]}
        format="step"
        onClose={onClose}
        onExported={onExported}
      />
    );
    await screen.findByText('Pegs');
    expect(screen.getByRole('radio', { name: 'STEP' })).toBeChecked();
  });

  it('says what to do when the designs have too many colors for one project', async () => {
    const colored = Array.from({ length: 17 }, (_, i) =>
      design(`Bin ${i}`, {
        featureColors: {
          ...DEFAULT_BIN_PARAMS.featureColors,
          enabled: true,
          body: `#ff00${(i + 16).toString(16)}`,
        },
      })
    );
    build.mockResolvedValue({
      pieces: [{ data: STL, label: 'bin' }],
      faceGroups: [{ tag: 0, start: 0, count: 1 }],
    });
    await open(...colored);
    pick('One project');
    fireEvent.click(download('3MF'));
    const message = 'One project holds up to 16 colors. Choose one file per design.';
    await waitFor(() => expect(toasts()).toContain(message));
    expect(deliver).not.toHaveBeenCalled();
    expect(onExported).not.toHaveBeenCalled();

    pick('One per design');
    fireEvent.click(download('3MF'));
    await waitFor(() => expect(deliver).toHaveBeenCalledTimes(1));
  });

  it.each([
    ['the same', true],
    ['other', false],
  ])(
    'does not advise separate files when one design has too many colors, beside one with %s colors',
    async (_, same) => {
      const { featureColors } = DEFAULT_BIN_PARAMS;
      const cells = Object.fromEntries(
        Object.keys(featureColors.lip.cells).map((cell, i) => [
          cell,
          `#${i.toString(16).repeat(6)}`,
        ])
      );
      const lip = { corners: 4, bands: 4, cells } as const;
      build.mockResolvedValue({
        pieces: [{ data: STL, label: 'bin' }],
        faceGroups: [{ tag: 0, start: 0, count: 1 }],
      });
      const rainbow = { featureColors: { ...featureColors, enabled: true, lip } };
      await open(design('Rainbow', rainbow), design('Pegs', same ? rainbow : {}));
      pick('One project');
      fireEvent.click(download('3MF'));
      const message =
        'One design has more than 16 colors. Use fewer colors in it, or export it as STL.';
      await waitFor(() => expect(toasts()).toEqual([message]));
      expect(deliver).not.toHaveBeenCalled();
    }
  );

  it('stops an export that the browser cannot hold', async () => {
    const heavy = { width: 10, depth: 10, base: { ...DEFAULT_BIN_PARAMS.base, lightweight: true } };
    await open(...Array.from({ length: 25 }, (_, i) => design(`Big ${i}`, heavy)));
    pick('3MF');
    expect(download('3MF')).toBeEnabled();
    pick('One project');
    expect(download('3MF')).toBeDisabled();
    expect(
      screen.getByText('Too large for one project. Choose one file per design.')
    ).toBeInTheDocument();
  });

  it('exports nothing when the last edit of the open design could not be saved', async () => {
    settle.mockResolvedValueOnce(false);
    listDesigns.mockResolvedValue(ok([design('Pegs')]));
    render(<BatchExportDialog designIds={['pegs']} onClose={onClose} onExported={onExported} />);
    expect(await screen.findByRole('status')).toHaveTextContent('Save failed');
    expect(listDesigns).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /^Download/ })).not.toBeInTheDocument();
  });

  it('holds the dialog while the design files download, and forgets them once it closes', async () => {
    let land: (value: unknown) => void = () => undefined;
    downloadJson.mockReturnValue(new Promise((resolve) => (land = resolve)));
    await open(design('Pegs'));
    pick('JSON');
    fireEvent.click(download('JSON'));
    expect(download('JSON')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    cleanup();
    land(ok(undefined));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onExported).not.toHaveBeenCalled();
  });
});
