import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '../../constants';
import { useDesignerStore } from '../../store';
import type { BinParams } from '../../types';
import { createDefaultCutout } from '../panel/CutoutsSection/cutoutHelpers';
import type { TriedBuild } from '../../utils/findBuildCause';
import { FindCause } from './FindCause';
import type * as BridgeModule from '@/shared/generation/bridge';
import { designId } from '@/core/types';
import type { VariantContext } from '../../hooks/useVariantContext';

const NOT_A_VARIANT = { isVariant: false, isLoading: false, parentId: null, parentName: '' };
const variant = vi.hoisted(() => ({
  value: {} as Pick<VariantContext, 'isVariant' | 'isLoading' | 'parentId' | 'parentName'>,
}));
const openParentDesign = vi.hoisted(() => vi.fn());

vi.mock('../../hooks/useVariantContext', () => ({
  useVariantContext: (): VariantContext => ({
    ...variant.value,
    parentParams: null,
    overrides: {},
    orphans: [],
    reload: () => undefined,
  }),
}));
vi.mock('../../utils/openParentDesign', () => ({ openParentDesign }));

vi.mock('@/shared/generation/bridge', async (importOriginal) => ({
  ...(await importOriginal<typeof BridgeModule>()),
  recordBuildDiagnosis: vi.fn(),
}));

const base = DEFAULT_BIN_PARAMS;
const failed: TriedBuild = { built: false, failure: null };

const design: BinParams = {
  ...base,
  lid: { ...base.lid, enabled: false },
  label: { ...base.label, enabled: false },
  scoop: { ...base.scoop, enabled: false },
  walls: { ...base.walls, enabled: false },
  wallPattern: { ...base.wallPattern, enabled: false },
  handles: { ...base.handles, enabled: true },
  cutouts: [],
};

const unless =
  (breaks: (p: BinParams) => boolean) =>
  (p: BinParams): Promise<TriedBuild> =>
    Promise.resolve(breaks(p) ? failed : { built: true });

beforeEach(() => {
  variant.value = NOT_A_VARIANT;
  resetAllStores();
  useDesignerStore.setState({ params: design });
});

describe('FindCause', () => {
  it('names the feature that breaks the build, and turns it off in one undo step', async () => {
    render(<FindCause tryBuild={unless((p) => p.handles.enabled)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Find the cause' }));
    expect(await screen.findByText('Cause: Handles')).toBeInTheDocument();

    const before = useDesignerStore.getState().history.past.length;
    fireEvent.click(screen.getByRole('button', { name: 'Turn it off' }));
    const after = useDesignerStore.getState();
    expect(after.params.handles.enabled).toBe(false);
    expect(after.history.past).toHaveLength(before + 1);
    // The answer was of the old settings, so the panel starts over.
    expect(screen.getByRole('button', { name: 'Find the cause' })).toBeInTheDocument();
  });

  it('claims no combination when two features each break the build', async () => {
    useDesignerStore.setState({ params: { ...design, scoop: { ...base.scoop, enabled: true } } });
    render(<FindCause tryBuild={unless((p) => p.handles.enabled || p.scoop.enabled)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Find the cause' }));
    expect(
      await screen.findByText(
        'The bin still fails when this check turns off one feature at a time. It builds with all of them off.'
      )
    ).toBeInTheDocument();
  });

  it('offers the parent design in place of a fix in a variant, whose parent owns its settings', async () => {
    variant.value = {
      isVariant: true,
      isLoading: false,
      parentId: designId('p1'),
      parentName: 'Toolbox',
    };
    render(<FindCause tryBuild={unless((p) => p.handles.enabled)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Find the cause' }));
    expect(await screen.findByText('Cause: Handles')).toBeInTheDocument();
    expect(screen.getByText('These values come from Toolbox.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Turn it off' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open parent' }));
    expect(openParentDesign).toHaveBeenCalledWith('p1');
    expect(useDesignerStore.getState().params.handles.enabled).toBe(true);
  });

  it('offers no fix while it reads whether the design is a variant', async () => {
    variant.value = { ...NOT_A_VARIANT, isLoading: true };
    render(<FindCause tryBuild={unless((p) => p.handles.enabled)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Find the cause' }));
    expect(await screen.findByText('Cause: Handles')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Turn it off' })).not.toBeInTheDocument();
  });

  it('names a pocket by its name in the editor, or by its shape, and hides it', async () => {
    const pockets = [
      { ...createDefaultCutout('a', 'rectangle', 5, 5, 20, 15), label: 'Engraved text' },
      {
        ...createDefaultCutout('b', 'circle', 20, 20, 5, 5),
        name: 'Wrench',
        label: 'Engraved text',
      },
    ];
    const noHandles = {
      ...design,
      handles: { ...design.handles, enabled: false },
      cutouts: pockets,
    };
    useDesignerStore.setState({ params: noHandles });
    const shown = (id: string) => (p: BinParams) =>
      p.cutouts.some((c) => c.id === id && c.hidden !== true);
    const { unmount } = render(<FindCause tryBuild={unless(shown('b'))} />);
    fireEvent.click(screen.getByRole('button', { name: 'Find the cause' }));
    expect(await screen.findByText('Cause: Pocket "Wrench"')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hide the pocket' }));
    expect(useDesignerStore.getState().params.cutouts.map((c) => c.hidden === true)).toEqual([
      false,
      true,
    ]);
    unmount();

    useDesignerStore.setState({ params: noHandles });
    render(<FindCause tryBuild={unless(shown('a'))} />);
    fireEvent.click(screen.getByRole('button', { name: 'Find the cause' }));
    expect(await screen.findByText('Cause: Pocket "Rectangle 20×15"')).toBeInTheDocument();
  });

  it('says that the bin builds now when the same settings build', async () => {
    render(<FindCause tryBuild={unless(() => false)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Find the cause' }));
    expect(await screen.findByText('The bin builds now. Retry to show it.')).toBeInTheDocument();
  });

  it('says that the export works now when an export search builds', async () => {
    render(<FindCause tryBuild={unless(() => false)} source="export" />);
    fireEvent.click(screen.getByRole('button', { name: 'Find the cause' }));
    expect(
      await screen.findByText('The export works now. Download the bin again.')
    ).toBeInTheDocument();
  });

  it('shows the progress, and an edit ends the search', async () => {
    let release: (tried: TriedBuild) => void = () => undefined;
    const tryBuild = vi.fn(
      () =>
        new Promise<TriedBuild>((resolve) => {
          release = resolve;
        })
    );
    render(<FindCause tryBuild={tryBuild} />);
    fireEvent.click(screen.getByRole('button', { name: 'Find the cause' }));
    // One feature: the first build, all off, then the handles.
    expect(screen.getByText('Checking 1 of 3')).toBeInTheDocument();

    act(() => useDesignerStore.getState().setParam('height', 4));
    expect(screen.getByRole('button', { name: 'Find the cause' })).toBeInTheDocument();
    await act(async () => release(failed));
    expect(tryBuild).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/^Cause:/)).not.toBeInTheDocument();
  });

  it('aborts the build that runs when the panel goes away', () => {
    const signals: AbortSignal[] = [];
    const tryBuild = (_p: BinParams, signal: AbortSignal): Promise<TriedBuild> => {
      signals.push(signal);
      return new Promise<TriedBuild>(() => undefined);
    };
    const { unmount } = render(<FindCause tryBuild={tryBuild} />);
    fireEvent.click(screen.getByRole('button', { name: 'Find the cause' }));
    expect(signals.map((signal) => signal.aborted)).toEqual([false]);
    unmount();
    expect(signals.map((signal) => signal.aborted)).toEqual([true]);
  });

  it('stops on Stop', async () => {
    const tryBuild = vi.fn(() => new Promise<TriedBuild>(() => undefined));
    render(<FindCause tryBuild={tryBuild} />);
    fireEvent.click(screen.getByRole('button', { name: 'Find the cause' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(screen.getByRole('button', { name: 'Find the cause' })).toBeInTheDocument();
  });

  it('says that the check could not run, and offers it again', async () => {
    render(<FindCause tryBuild={() => Promise.reject(new Error('no engine'))} />);
    fireEvent.click(screen.getByRole('button', { name: 'Find the cause' }));
    expect(await screen.findByText('The check could not run.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Find the cause' })).toBeInTheDocument();
  });
});
