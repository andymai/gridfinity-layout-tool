import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FitTestButton } from './FitTestButton';
import { useSettingsStore } from '@/core/store/settings';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams, Cutout } from '@/shared/types/bin';
import { resetAllStores } from '@/test/testUtils';
import { layoutCommands } from '@/test/layoutCommands';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const downloadCard = vi.fn().mockResolvedValue(true);
let canExport = true;

vi.mock('../../hooks/useFitTestExport', () => ({
  FIT_TEST_BASE_NAME: 'fit-test',
  FIT_TEST_OUTLINE_BASE_NAME: 'fit-test-outline',
  useFitTestExport: () => ({ isExporting: false, canExport, downloadCard }),
}));

const BUTTON = 'binDesigner.cutouts.fitTest.button';
const OUTLINE = 'binDesigner.cutouts.fitTest.modeOutline';

const cutout = (over: Partial<Cutout> = {}): Cutout => ({
  id: 'c1',
  shape: 'circle',
  x: 10,
  y: 10,
  width: 12,
  depth: 12,
  cutDepth: 8,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  ...over,
});

function setDesign(over: Partial<BinParams> = {}, cutouts: Cutout[] = [cutout()]): void {
  useDesignerStore.setState({
    params: {
      ...DEFAULT_BIN_PARAMS,
      width: 2,
      depth: 2,
      height: 4,
      style: 'solid',
      base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
      cutouts,
      cutoutConfig: { topOffset: 0 },
      ...over,
    },
  });
}

describe('FitTestButton', () => {
  beforeEach(() => {
    resetAllStores();
    downloadCard.mockClear();
    canExport = true;
  });

  it('stays away until the design has something to fit-test', () => {
    setDesign({}, []);
    render(<FitTestButton />);
    expect(screen.queryByRole('button', { name: BUTTON })).toBeNull();
  });

  it('stays away on a hollow bin, which has no fill to slice', () => {
    setDesign({ base: { ...DEFAULT_BIN_PARAMS.base, solid: false } });
    render(<FitTestButton />);
    expect(screen.queryByRole('button', { name: BUTTON })).toBeNull();
  });

  it('offers the fit test once a cutout exists', () => {
    setDesign();
    render(<FitTestButton />);
    expect(screen.getByRole('button', { name: BUTTON })).toBeEnabled();
  });

  it('disables the button when no bridge is ready', () => {
    setDesign();
    canExport = false;
    render(<FitTestButton />);
    expect(screen.getByRole('button', { name: BUTTON })).toBeDisabled();
  });

  it('names the dialog after the fit test', async () => {
    setDesign();
    render(<FitTestButton />);
    fireEvent.click(screen.getByRole('button', { name: BUTTON }));
    expect(
      await screen.findByRole('dialog', { name: 'binDesigner.cutouts.fitTest.dialogTitle' })
    ).toBeInTheDocument();
    expect(screen.getAllByText('binDesigner.cutouts.fitTest.dialogTitle')).toHaveLength(1);
    expect(screen.getByText('binDesigner.cutouts.fitTest.dialogDescription')).toBeVisible();
  });

  it('opens the dialog and downloads at the default thickness', async () => {
    setDesign({}, [cutout({ cutDepth: 4 })]);
    render(<FitTestButton />);
    fireEvent.click(screen.getByRole('button', { name: BUTTON }));

    const download = await screen.findByRole('button', { name: /download/i });
    fireEvent.click(download);

    await waitFor(() => expect(downloadCard).toHaveBeenCalled());
    // clamp(deepest=4, 3, 5) is the value the dialog opens on.
    expect(downloadCard.mock.calls[0][0]).toMatchObject({ format: 'stl', thicknessMm: 4 });
  });

  it('passes the configured print bed so an oversize card is split', async () => {
    setDesign({ width: 8 });
    layoutCommands.setPrintBedSize(180, 180);
    render(<FitTestButton />);
    fireEvent.click(screen.getByRole('button', { name: BUTTON }));
    fireEvent.click(await screen.findByRole('button', { name: /download/i }));

    await waitFor(() => expect(downloadCard).toHaveBeenCalled());
    expect(downloadCard.mock.calls[0][0].bed).toEqual({ width: 180, depth: 180 });
  });

  it('warns before export when the card will not fit the bed', async () => {
    setDesign({ width: 8 });
    layoutCommands.setPrintBedSize(180, 180);
    render(<FitTestButton />);
    fireEvent.click(screen.getByRole('button', { name: BUTTON }));
    // The split is planned client-side from the same plan the worker cuts from,
    // so the dialog can say so before anything is generated.
    expect(await screen.findByText(/fitTest.warnSplit/)).toBeInTheDocument();
  });

  it('refuses STEP for a design with imported mesh cutouts', async () => {
    setDesign(
      {
        meshAssets: {
          m1: {
            id: 'm1',
            name: 'tool',
            data: new Uint8Array([1]),
            triangleCount: 1,
            bbox: { min: [0, 0, 0], max: [1, 1, 1] },
          } as never,
        },
      },
      [cutout({ shape: 'mesh', meshId: 'm1' })]
    );
    render(<FitTestButton />);
    fireEvent.click(screen.getByRole('button', { name: BUTTON }));

    // The format picker is a radio group, and it marks an unavailable format
    // with aria-disabled rather than the disabled attribute so the option stays
    // focusable and can explain itself.
    const step = await screen.findByRole('radio', { name: /step/i });
    expect(step).toHaveAttribute('aria-disabled', 'true');
  });

  it('prints only the outline when asked, at its default size', async () => {
    setDesign();
    render(<FitTestButton />);
    fireEvent.click(screen.getByRole('button', { name: BUTTON }));
    fireEvent.click(await screen.findByRole('radio', { name: OUTLINE }));
    expect(screen.getByText('binDesigner.cutouts.fitTest.dialogDescriptionOutline')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /download/i }));

    await waitFor(() => expect(downloadCard).toHaveBeenCalled());
    expect(downloadCard.mock.calls[0][0]).toMatchObject({
      mode: 'outline',
      outline: { heightMm: 0.6, wallMm: 1.2 },
      baseName: 'fit-test-outline',
    });
  });

  it('swaps the card thickness for the outline height and ring width', async () => {
    setDesign();
    render(<FitTestButton />);
    fireEvent.click(screen.getByRole('button', { name: BUTTON }));
    expect(
      await screen.findByLabelText('binDesigner.cutouts.fitTest.thickness')
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: OUTLINE }));
    expect(screen.queryByLabelText('binDesigner.cutouts.fitTest.thickness')).toBeNull();
    expect(screen.getByLabelText('binDesigner.cutouts.fitTest.outlineHeight')).toBeInTheDocument();
    expect(screen.getByLabelText('binDesigner.cutouts.fitTest.outlineWall')).toBeInTheDocument();
  });

  it('prices a thin outline as solid, however wide its rings are', async () => {
    const square = { shape: 'rectangle', width: 80, depth: 80 } as const;
    setDesign(
      { width: 5, depth: 5 },
      [10, 110].flatMap((x) => [10, 110].map((y) => cutout({ ...square, id: `${x}-${y}`, x, y })))
    );
    render(<FitTestButton />);
    fireEvent.click(screen.getByRole('button', { name: BUTTON }));
    fireEvent.click(await screen.findByRole('radio', { name: OUTLINE }));
    const ring = screen.getByLabelText('binDesigner.cutouts.fitTest.outlineWall');
    fireEvent.change(ring, { target: { value: '2.4' } });
    fireEvent.blur(ring);
    const weightAt = (infillPercent: number): string | undefined => {
      const { settings, updateSetting } = useSettingsStore.getState();
      act(() => updateSetting('printSettings', { ...settings.printSettings, infillPercent }));
      return screen.getAllByText(/ g · /)[0].textContent?.split(' g')[0];
    };
    expect(Number(weightAt(100))).toBeGreaterThan(2);
    expect(weightAt(0)).toBe(weightAt(100));
  });

  it('has no STEP for the outline, and drops a STEP pick on the way in', async () => {
    setDesign();
    render(<FitTestButton />);
    fireEvent.click(screen.getByRole('button', { name: BUTTON }));
    fireEvent.click(await screen.findByRole('radio', { name: /step/i }));
    fireEvent.click(screen.getByRole('radio', { name: OUTLINE }));

    expect(screen.getByRole('radio', { name: /step/i })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(screen.getByRole('button', { name: /download/i }));
    await waitFor(() => expect(downloadCard).toHaveBeenCalled());
    expect(downloadCard.mock.calls[0][0]).toMatchObject({ mode: 'outline', format: 'stl' });
  });

  it('keeps an outline whole on a bed its card would overflow', async () => {
    setDesign({ width: 8 });
    layoutCommands.setPrintBedSize(180, 180);
    render(<FitTestButton />);
    fireEvent.click(screen.getByRole('button', { name: BUTTON }));
    expect(await screen.findByText(/fitTest.warnSplit/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: OUTLINE }));
    expect(screen.queryByText(/fitTest.warnSplit/)).toBeNull();
  });

  it('warns that an outline seam crosses a channel it cannot avoid', async () => {
    setDesign({ width: 4, depth: 1 }, [
      cutout({
        shape: 'rectangle',
        x: 5,
        y: 10,
        width: 20,
        depth: 15,
        openSides: [{ side: 'right' }],
      }),
    ]);
    layoutCommands.setPrintBedSize(100, 100);
    render(<FitTestButton />);
    fireEvent.click(screen.getByRole('button', { name: BUTTON }));
    fireEvent.click(await screen.findByRole('radio', { name: OUTLINE }));
    expect(screen.getByText('binDesigner.cutouts.fitTest.warnSeamThroughOutline')).toBeVisible();
  });
});
