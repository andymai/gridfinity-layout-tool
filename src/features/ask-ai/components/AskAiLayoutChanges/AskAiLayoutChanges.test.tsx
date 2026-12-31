import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import type { PreparedCall } from '@/agent/client/session';
import { useLayoutStore, useSelectionStore } from '@/core/store';
import { binId, designId, gridUnits, heightUnits, layerId, layoutId } from '@/core/types';
import {
  keptWholeDesigns,
  registerKeptWholeDesigns,
} from '@/shared/hooks/useLinkedDesignsKeptWhole';
import {
  createShapedTestLayout,
  createTestBin,
  createTestLayout,
  resetAllStores,
} from '@/test/testUtils';
import type { LayoutChangeCheck } from '../../adapter';
import type { ChangeCallData } from '../../utils/browserCalls';
import { AskAiLayoutChanges } from './AskAiLayoutChanges';

const withData = (call: PreparedCall, extra: Partial<ChangeCallData>): PreparedCall => ({
  ...call,
  data: { ...(call.data as ChangeCallData), ...extra },
});

const rows = (): (string | null)[] =>
  within(screen.getByRole('list', { name: 'Checks of the changed layout' }))
    .getAllByRole('listitem')
    .map((row) => row.textContent);

const addBin = (layoutIdValue: string): PreparedCall => ({
  id: 'c',
  kind: 'change',
  title: 'Add a bin',
  preview: null,
  data: {
    input: {
      summary: 'Add a bin',
      ops: [
        {
          op: 'addBin',
          ref: 'm3',
          layer: { id: 'layer1' },
          x: 0,
          y: 0,
          width: 1,
          depth: 1,
          height: 3,
          label: 'M3',
        },
      ],
    },
    layoutId: layoutIdValue,
  },
  unavailable: false,
});

beforeEach(() => {
  resetAllStores();
  useLayoutStore.setState({ layout: createTestLayout(), activeLayoutId: layoutId('desk') });
  useSelectionStore.setState({ activeLayerId: layerId('layer1') });
});

describe('AskAiLayoutChanges', () => {
  it('draws the layout after the change and lists it by kind', () => {
    render(<AskAiLayoutChanges call={addBin('desk')} previewing={false} />);
    expect(screen.getByRole('img', { name: 'The layout after the changes' })).toBeInTheDocument();
    expect(screen.getAllByText(/M3/).length).toBeGreaterThan(0);
  });

  it('names the bins that stay only when the layout has some', () => {
    const { unmount } = render(<AskAiLayoutChanges call={addBin('desk')} previewing={false} />);
    expect(screen.getByText('New')).toBeInTheDocument();
    expect(screen.queryByText('Already there')).toBeNull();
    unmount();

    const layout = createTestLayout();
    useLayoutStore.setState({
      layout: {
        ...layout,
        bins: [
          {
            id: binId('old'),
            layerId: layout.layers[0].id,
            x: gridUnits(4),
            y: gridUnits(4),
            width: gridUnits(1),
            depth: gridUnits(1),
            height: heightUnits(3),
            category: layout.categories[0].id,
            label: 'Old',
            notes: '',
          },
        ],
      },
    });
    render(<AskAiLayoutChanges call={addBin('desk')} previewing={false} />);
    expect(screen.getByText('Already there')).toBeInTheDocument();
  });

  it('says that the grid shows the change, only while it does', () => {
    const line = 'The grid shows these changes until you choose.';
    const { rerender } = render(<AskAiLayoutChanges call={addBin('desk')} previewing />);
    expect(screen.getByText(line)).toBeInTheDocument();
    rerender(<AskAiLayoutChanges call={addBin('desk')} previewing={false} />);
    expect(screen.queryByText(line)).toBeNull();
  });

  it('says that the grid shows one layer at a time when the change is on another layer', () => {
    useSelectionStore.setState({ activeLayerId: layerId('layer2') });
    render(<AskAiLayoutChanges call={addBin('desk')} previewing />);
    expect(
      screen.getByText(
        'The grid shows these changes one layer at a time. Switch layers to see them all.'
      )
    ).toBeInTheDocument();
  });

  it('says that the grid shows a new layer only after Apply, and does not say to switch to it', () => {
    const call = addBin('desk');
    const onNewLayer = {
      ...call,
      data: {
        input: {
          summary: 'Add a layer with a bin',
          ops: [
            { op: 'addLayer', ref: 'top' },
            { op: 'addBin', layer: { ref: 'top' }, x: 0, y: 0, width: 1, depth: 1, height: 3 },
          ],
        },
        layoutId: 'desk',
      },
    };
    render(<AskAiLayoutChanges call={onNewLayer} previewing />);
    expect(
      screen.getByText(
        'The grid shows the changes of one layer at a time. It shows a new layer only after you apply the change.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/Switch layers/)).toBeNull();
  });

  describe('behind the chat', () => {
    const CLOSE = 'Close Ask AI to see these changes.';
    const LAYERS =
      'Close Ask AI to see these changes, one layer at a time. Switch layers to see them all.';
    const AFTER_APPLY = 'A new layer shows only after you apply the change.';
    const resize = { op: 'setGridSize', width: 12, depth: 12 };
    const bin = { op: 'addBin', x: 0, y: 0, width: 1, depth: 1, height: 3 };
    const onLayer1 = { ...bin, layer: { id: 'layer1' } };
    const newLayer = { op: 'addLayer', ref: 'top' };
    const onNewLayer = [newLayer, { ...bin, layer: { ref: 'top' } }];
    const shape = {
      op: 'setDrawerOutline',
      points: [
        { x: 0, y: 0 },
        { x: 260, y: 0 },
        { x: 260, y: 84 },
        { x: 160, y: 84 },
        { x: 160, y: 170 },
        { x: 0, y: 170 },
      ],
    };

    it.each([
      { name: 'a new grid size', ops: [resize], active: 'layer1', line: CLOSE },
      { name: 'a new drawer shape', ops: [shape], active: 'layer1', line: CLOSE },
      { name: 'an empty new layer', ops: [newLayer], active: 'layer1', line: AFTER_APPLY },
      {
        name: 'a bin on the open layer and an empty new layer',
        ops: [onLayer1, newLayer],
        active: 'layer1',
        line: `${CLOSE} ${AFTER_APPLY}`,
      },
      {
        name: 'a new grid size and a bin on a new layer',
        ops: [resize, ...onNewLayer],
        active: 'layer1',
        line: `${CLOSE} ${AFTER_APPLY}`,
      },
      {
        name: 'a bin on another layer and a bin on a new layer',
        ops: [onLayer1, ...onNewLayer],
        active: 'layer2',
        line: `${LAYERS} ${AFTER_APPLY}`,
      },
    ])('tells how to see $name', ({ ops, active, line }) => {
      useSelectionStore.setState({ activeLayerId: layerId(active) });
      const call = withData(addBin('desk'), { input: { summary: 'Change', ops } });
      render(<AskAiLayoutChanges call={call} previewing behind />);
      expect(screen.getByText(line)).toBeInTheDocument();
    });

    it('gives no direction for a set that the grid does not show', () => {
      const ops = [{ op: 'setLowProfileBase', enabled: true }];
      const call = withData(addBin('desk'), { input: { summary: 'Low profile', ops } });
      render(<AskAiLayoutChanges call={call} previewing behind />);
      expect(screen.getByText('Low-profile base')).toBeInTheDocument();
      expect(screen.queryByText(/Close Ask AI/)).toBeNull();
    });
  });

  it('names no grid for a set that changes no bin on it', () => {
    const call = addBin('desk');
    const onlyLayer = {
      ...call,
      data: {
        input: { summary: 'Add a layer', ops: [{ op: 'addLayer', ref: 'top' }] },
        layoutId: 'desk',
      },
    };
    render(<AskAiLayoutChanges call={onlyLayer} previewing />);
    expect(screen.queryByText(/The grid shows/)).toBeNull();
  });

  it('shows a set that only shifts the grid: the shift on each axis, and the bins it stashes', () => {
    const layout = createShapedTestLayout();
    useLayoutStore.setState({
      layout: {
        ...layout,
        bins: [
          {
            id: binId('glue'),
            layerId: layout.layers[0].id,
            x: gridUnits(5),
            y: gridUnits(0),
            width: gridUnits(1),
            depth: gridUnits(1),
            height: heightUnits(3),
            category: layout.categories[0].id,
            label: 'Glue',
            notes: '',
          },
        ],
      },
    });
    const call = addBin('desk');
    const shift = {
      ...call,
      data: {
        input: { summary: 'Shift the grid', ops: [{ op: 'setGridShift', x: 5 }] },
        layoutId: 'desk',
      },
    };
    render(<AskAiLayoutChanges call={shift} previewing />);
    expect(screen.getByText('Grid shift X: 5 mm')).toBeInTheDocument();
    expect(screen.getByText('Grid shift Y: 0 mm')).toBeInTheDocument();
    expect(screen.getByText('1 bin to the stash')).toBeInTheDocument();
    expect(screen.getByText('Glue')).toBeInTheDocument();
  });

  it('shows a drawer shape with its size, the drawer that it records and the bins that it stashes', () => {
    const layout = createTestLayout({
      bins: [createTestBin({ id: binId('glue'), x: gridUnits(4), y: gridUnits(2), label: 'Glue' })],
    });
    useLayoutStore.setState({
      layout: {
        ...layout,
        drawer: { ...layout.drawer, width: gridUnits(6), depth: gridUnits(4) },
      },
    });
    const points = [
      { x: 0, y: 0 },
      { x: 260, y: 0 },
      { x: 260, y: 84 },
      { x: 160, y: 84 },
      { x: 160, y: 170 },
      { x: 0, y: 170 },
    ];
    const shape = {
      ...addBin('desk'),
      data: {
        input: { summary: 'Shape the drawer', ops: [{ op: 'setDrawerOutline', points }] },
        layoutId: 'desk',
      },
    };
    const { container } = render(<AskAiLayoutChanges call={shape} previewing />);
    expect(screen.getByText('Custom drawer shape')).toBeInTheDocument();
    expect(screen.getByText('260 × 170 mm')).toBeInTheDocument();
    expect(screen.getByText('Records the measured drawer as 260 × 170 mm')).toBeInTheDocument();
    expect(screen.getByText('1 bin to the stash')).toBeInTheDocument();
    expect(container.querySelector('[data-drawer-shape]')).not.toBeNull();
  });

  it('shows a move of the half column and the half row with the sidebar button titles', () => {
    const layout = createTestLayout();
    useLayoutStore.setState({
      layout: {
        ...layout,
        drawer: { ...layout.drawer, width: gridUnits(6.5), depth: gridUnits(4.5) },
      },
    });
    const call = addBin('desk');
    const half = {
      ...call,
      data: {
        input: {
          summary: 'Half units on the left and front',
          ops: [{ op: 'setHalfUnitEdge', column: 'left', row: 'front' }],
        },
        layoutId: 'desk',
      },
    };
    render(<AskAiLayoutChanges call={half} previewing />);
    expect(screen.getByText('Place half-unit column on the left')).toBeInTheDocument();
    expect(screen.getByText('Place half-unit row at the bottom')).toBeInTheDocument();
  });

  it('shows a set that only sets the print bed, with its size', () => {
    const call = addBin('desk');
    const bed = {
      ...call,
      data: {
        input: { summary: 'Print bed', ops: [{ op: 'setPrintBed', width: 180, depth: 200 }] },
        layoutId: 'desk',
      },
    };
    render(<AskAiLayoutChanges call={bed} previewing />);
    expect(screen.getByText('Print bed')).toBeInTheDocument();
    expect(screen.getByText('180 × 200 mm')).toBeInTheDocument();
  });

  it('shows a set that only turns on Low-profile base, with the room that each bin gains', () => {
    const call = addBin('desk');
    const low = {
      ...call,
      data: {
        input: { summary: 'Low profile', ops: [{ op: 'setLowProfileBase', enabled: true }] },
        layoutId: 'desk',
      },
    };
    render(<AskAiLayoutChanges call={low} previewing />);
    expect(screen.getByText('Low-profile base')).toBeInTheDocument();
    expect(screen.getByText('On')).toBeInTheDocument();
    expect(screen.getByText(/Bins get 1.1mm more room inside/)).toBeInTheDocument();
    expect(screen.queryByText(/The grid shows/)).toBeNull();
  });

  it('shows Low-profile base turning off, with no promise of more room', () => {
    useLayoutStore.setState({ layout: createTestLayout({ lowProfileBase: true }) });
    const call = addBin('desk');
    const off = {
      ...call,
      data: {
        input: { summary: 'Standard base', ops: [{ op: 'setLowProfileBase', enabled: false }] },
        layoutId: 'desk',
      },
    };
    render(<AskAiLayoutChanges call={off} previewing />);
    expect(screen.getByText('Low-profile base')).toBeInTheDocument();
    expect(screen.getByText('Off')).toBeInTheDocument();
    expect(screen.queryByText(/more room inside/)).toBeNull();
  });

  it('keys no bin as changed when the change moves no bin', () => {
    const call = addBin('desk');
    const low = {
      ...call,
      data: {
        input: { summary: 'Low-profile base', ops: [{ op: 'setLowProfileBase', enabled: true }] },
        layoutId: 'desk',
      },
    };
    render(<AskAiLayoutChanges call={low} previewing={false} />);
    expect(screen.getByRole('img', { name: 'The layout after the changes' })).toBeInTheDocument();
    expect(screen.queryByText('Changed')).toBeNull();
    expect(screen.queryByText('New')).toBeNull();
  });

  it('lists the findings of the proposed layout, problems first, and marks the added ones', () => {
    const check = vi.fn<LayoutChangeCheck>(() => ({
      findings: [
        { code: 'binsInStash', severity: 'warning', count: 1, added: false },
        { code: 'binsOverlap', severity: 'problem', count: 2, added: true },
      ],
    }));
    render(<AskAiLayoutChanges call={withData(addBin('desk'), { check })} previewing={false} />);
    expect(rows()).toEqual([
      'Problem: Bins overlap · Added by this change',
      'Warning: Bins in the stash',
    ]);
    const [proposed, live] = check.mock.calls.at(-1) ?? [];
    expect(proposed?.bins.map((bin) => bin.label)).toEqual(['M3']);
    expect(live).toBe(useLayoutStore.getState().layout);
  });

  it('runs the checks again on each live edit', () => {
    const check = vi.fn<LayoutChangeCheck>((proposed) => ({
      findings:
        proposed.bins.length > 1
          ? [{ code: 'binsOverlap', severity: 'problem', count: 2, added: true }]
          : [],
    }));
    render(<AskAiLayoutChanges call={withData(addBin('desk'), { check })} previewing={false} />);
    expect(screen.getByText('The checks found nothing on the changed layout.')).toBeInTheDocument();
    const layout = useLayoutStore.getState().layout;
    act(() => {
      useLayoutStore.setState({
        layout: {
          ...layout,
          bins: [
            {
              id: binId('old'),
              layerId: layout.layers[0].id,
              x: gridUnits(4),
              y: gridUnits(4),
              width: gridUnits(1),
              depth: gridUnits(1),
              height: heightUnits(3),
              category: layout.categories[0].id,
              label: 'Old',
              notes: '',
            },
          ],
        },
      });
    });
    expect(rows()).toEqual(['Problem: Bins overlap · Added by this change']);
  });

  it('runs the checks again when a linked design changes', () => {
    let keptWhole: ReadonlySet<ReturnType<typeof designId>> = new Set();
    let changed = (): void => undefined;
    registerKeptWholeDesigns({
      read: () => keptWhole,
      subscribe: (onChange) => {
        changed = onChange;
        return () => undefined;
      },
    });
    try {
      const check = vi.fn<LayoutChangeCheck>(() => ({
        findings: keptWholeDesigns().has(designId('d'))
          ? [{ code: 'binsOverBed', severity: 'problem', count: 1, added: true }]
          : [],
      }));
      render(<AskAiLayoutChanges call={withData(addBin('desk'), { check })} previewing={false} />);
      expect(
        screen.getByText('The checks found nothing on the changed layout.')
      ).toBeInTheDocument();
      act(() => {
        keptWhole = new Set([designId('d')]);
        changed();
      });
      expect(rows()).toEqual(['Problem: Bins larger than the print bed · Added by this change']);
      const calls = check.mock.calls.length;
      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key: null }));
      });
      expect(check.mock.calls.length).toBeGreaterThan(calls);
    } finally {
      registerKeptWholeDesigns(null);
    }
  });

  it('shows the findings that the call brought when it has no checks to run again', () => {
    render(
      <AskAiLayoutChanges
        call={withData(addBin('desk'), {
          findings: [{ code: 'binsOverBed', severity: 'problem', count: 1, added: true }],
        })}
        previewing={false}
      />
    );
    expect(rows()).toEqual(['Problem: Bins larger than the print bed · Added by this change']);
  });

  it('says that the checks did not run when they failed, over any list', () => {
    const { rerender } = render(
      <AskAiLayoutChanges
        call={withData(addBin('desk'), {
          checksFailed: true,
          findings: [{ code: 'binsOverlap', severity: 'problem', count: 2, added: true }],
        })}
        previewing={false}
      />
    );
    const failed = 'The checks did not run on the changed layout, so its problems are not known.';
    expect(screen.getByText(failed)).toBeInTheDocument();
    expect(screen.queryByText(/Bins overlap/)).toBeNull();
    rerender(
      <AskAiLayoutChanges
        call={withData(addBin('desk'), {
          check: () => {
            throw new Error('registry');
          },
        })}
        previewing={false}
      />
    );
    expect(screen.getByText(failed)).toBeInTheDocument();
  });

  it('says nothing about checks for a call without them', () => {
    render(<AskAiLayoutChanges call={addBin('desk')} previewing={false} />);
    expect(screen.queryByText(/The checks/)).toBeNull();
  });

  it('says so when another layout is open', () => {
    render(<AskAiLayoutChanges call={addBin('garage')} previewing />);
    expect(screen.queryByRole('img', { name: 'The layout after the changes' })).toBeNull();
  });
});
