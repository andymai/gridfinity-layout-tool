import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { PreparedCall } from '@/agent/client/session';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useLayoutStore } from '@/core/store';
import { binId, designId, gridUnits, heightUnits, layoutId } from '@/core/types';
import { notifyLinkedExcessChanged, registerLinkedExcessResolver } from '@/shared/utils/collision';
import { registerLinkedSlantResolver } from '@/shared/utils/placedSlant';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import type { BaseplateCallData } from '../../utils/baseplateCalls';
import { AskAiSettingChanges, AskAiSettingGroups } from './AskAiSettingChanges';

beforeEach(() => {
  resetAllStores();
});

const call = (unavailable = false): PreparedCall => ({
  id: 'b',
  kind: 'change',
  title: 'Add magnets',
  preview: null,
  data: {
    tool: 'baseplate',
    input: {},
    layoutId: 'desk',
    changes: [{ path: 'magnetHoles', from: false, to: true }],
    params: {},
  },
  unavailable,
});

describe('AskAiSettingChanges', () => {
  it('lists each moved setting with its old and new value, and says the plate shows them', () => {
    render(<AskAiSettingChanges call={call()} previewing />);
    expect(screen.getByText('Magnets')).toBeInTheDocument();
    expect(screen.getByText('Magnet holes')).toBeInTheDocument();
    expect(screen.getByText('Off')).toBeInTheDocument();
    expect(screen.getByText('On')).toBeInTheDocument();
    expect(
      screen.getByText('The baseplate shows these changes until you choose.')
    ).toBeInTheDocument();
  });

  it('names the bins that a smaller grid puts in the stash', () => {
    const drawer = { width: gridUnits(4.5), depth: gridUnits(3), height: heightUnits(6) };
    const bins = [
      createTestBin({
        id: binId('p'),
        label: 'Pens',
        x: gridUnits(4),
        y: gridUnits(0),
        width: gridUnits(0.5),
        depth: gridUnits(1),
      }),
    ];
    useLayoutStore.setState({
      layout: createTestLayout({ drawer, bins, baseplateParams: DEFAULT_BASEPLATE_PARAMS }),
      activeLayoutId: layoutId('desk'),
    });
    const data = { tool: 'baseplate', layoutId: 'desk', changes: [], params: null };
    render(
      <AskAiSettingChanges
        call={{ ...call(), data: { ...data, input: { summary: 'Center', center: 'wholeCells' } } }}
        previewing
      />
    );
    expect(screen.getByText('Drawer width in grid units')).toBeInTheDocument();
    expect(
      screen.getByText('1 bin no longer fits and moves to the stash: Pens')
    ).toBeInTheDocument();
  });

  it('names a bin whose linked design gets a slant while the card waits', () => {
    let angleDeg = 0;
    registerLinkedExcessResolver(
      () => 0,
      () => angleDeg
    );
    registerLinkedSlantResolver(() => ({
      width: 1,
      depth: 1,
      height: 7,
      flatBase: false,
      ...(angleDeg > 0 ? { config: { angleDeg, side: 'left', endSupport: true } } : {}),
    }));
    onTestFinished(() => {
      registerLinkedExcessResolver(null);
      registerLinkedSlantResolver(null);
    });
    const at = (label: string, x: number) =>
      createTestBin({
        id: binId(label),
        label,
        x: gridUnits(x),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(1),
        height: heightUnits(7),
      });
    useLayoutStore.setState({
      layout: createTestLayout({
        bins: [at('Pens', 0), { ...at('Clips', 2), linkedDesignId: designId('clips') }],
        baseplateParams: DEFAULT_BASEPLATE_PARAMS,
      }),
      activeLayoutId: layoutId('desk'),
    });
    const input = { summary: 'Low', set: [{ path: 'lowProfileBase', value: true }] };
    const data = { tool: 'baseplate', layoutId: 'desk', input, changes: [], params: null };
    render(<AskAiSettingChanges call={{ ...call(), data }} previewing />);
    expect(screen.queryByText(/moves to the stash/)).not.toBeInTheDocument();

    act(() => {
      angleDeg = 43;
      notifyLinkedExcessChanged();
    });

    expect(
      screen.getByText('1 bin no longer fits and moves to the stash: Clips')
    ).toBeInTheDocument();
  });

  it('lists the changes against the settings as they are now', () => {
    useLayoutStore.setState({
      layout: createTestLayout({
        baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, magnetHoles: true },
      }),
      activeLayoutId: layoutId('desk'),
    });
    render(
      <AskAiSettingChanges
        call={{
          ...call(),
          data: {
            tool: 'baseplate',
            input: {
              summary: 'Pad',
              set: [
                { path: 'magnetHoles', value: true },
                { path: 'paddingLeft', value: 6 },
              ],
            },
            layoutId: 'desk',
            changes: [{ path: 'magnetHoles', from: false, to: true }],
            params: {},
          },
        }}
        previewing={false}
      />
    );
    expect(screen.queryByText('Magnet holes')).not.toBeInTheDocument();
    expect(screen.getByText('Left')).toBeInTheDocument();
  });

  it('lists the checks of the proposed plate, problems first, and marks what the change adds', () => {
    const data = call().data as BaseplateCallData;
    render(
      <AskAiSettingChanges
        call={{
          ...call(),
          data: {
            ...data,
            findings: [
              { code: 'plateOverDrawer', severity: 'warning', mm: 3, added: false },
              { code: 'pieceOverBed', severity: 'problem', count: 1, added: true },
            ],
          },
        }}
        previewing={false}
      />
    );
    const list = screen.getByRole('list', { name: 'Checks of the changed plate' });
    const items = within(list).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Problem: Piece larger than the print bed');
    expect(items[0]).toHaveTextContent('Added by this change');
    expect(items[1]).toHaveTextContent('Warning: Plate larger than the drawer');
    expect(items[1]).not.toHaveTextContent('Added by this change');
  });

  it('says when the checks found nothing, and when they did not run', () => {
    const data = call().data as BaseplateCallData;
    const { unmount } = render(
      <AskAiSettingChanges call={{ ...call(), data: { ...data, findings: [] } }} previewing />
    );
    expect(screen.getByText('The checks found nothing on the changed plate.')).toBeInTheDocument();
    unmount();
    render(
      <AskAiSettingChanges
        call={{ ...call(), data: { ...data, checksFailed: true } }}
        previewing={false}
      />
    );
    expect(
      screen.getByText(
        'The checks did not run on the changed plate, so its problems are not known.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/found nothing/)).not.toBeInTheDocument();
  });

  it('lists the Low-profile base under its panel label, with what it does to each bin', () => {
    useLayoutStore.setState({
      layout: createTestLayout({ baseplateParams: DEFAULT_BASEPLATE_PARAMS }),
      activeLayoutId: layoutId('desk'),
    });
    const set = [{ path: 'lowProfileBase', value: true }];
    render(
      <AskAiSettingChanges
        call={{
          ...call(),
          data: {
            tool: 'baseplate',
            input: { summary: 'Low', set },
            layoutId: 'desk',
            changes: [{ path: 'lowProfileBase', from: false, to: true }],
            params: {},
          },
        }}
        previewing={false}
      />
    );
    expect(screen.getByText('Low-profile base')).toBeInTheDocument();
    expect(screen.getByText(/Bins get 1.1mm more room inside/)).toBeInTheDocument();
  });

  it('does not promise more room when it turns the Low-profile base off', () => {
    useLayoutStore.setState({
      layout: createTestLayout({ baseplateParams: DEFAULT_BASEPLATE_PARAMS, lowProfileBase: true }),
      activeLayoutId: layoutId('desk'),
    });
    const set = [{ path: 'lowProfileBase', value: false }];
    render(
      <AskAiSettingChanges
        call={{
          ...call(),
          data: {
            tool: 'baseplate',
            input: { summary: 'Standard', set },
            layoutId: 'desk',
            changes: [{ path: 'lowProfileBase', from: true, to: false }],
            params: {},
          },
        }}
        previewing={false}
      />
    );
    expect(screen.getByText('Low-profile base')).toBeInTheDocument();
    expect(screen.queryByText(/Bins get 1.1mm more room inside/)).not.toBeInTheDocument();
  });

  it('says nothing about bins for a change that leaves the Low-profile base', () => {
    render(<AskAiSettingChanges call={call()} previewing={false} />);
    expect(screen.queryByText(/Bins get 1.1mm more room inside/)).not.toBeInTheDocument();
  });

  it('says when the changes cannot apply here', () => {
    render(<AskAiSettingChanges call={call(true)} previewing={false} />);
    expect(screen.queryByText(/shows these changes/)).not.toBeInTheDocument();
  });
});

describe('AskAiSettingGroups with links', () => {
  const linksTo = (shown: readonly string[]) => {
    const onShowMe = vi.fn();
    return {
      onShowMe,
      links: {
        showMe: { showMe: (label: string) => shown.includes(label), title: 'Show this control' },
        onShowMe,
      },
    };
  };
  const groups = [
    {
      group: 'base',
      label: 'Underside',
      rows: [
        { path: 'base.magnets', label: 'Base › Magnets', from: 'Off', to: 'On' },
        { path: 'height', label: 'Height', from: '3', to: '6' },
      ],
    },
  ];

  it('makes a row a button to the control of its own name', () => {
    const { links, onShowMe } = linksTo(['Height']);
    render(<AskAiSettingGroups groups={groups} links={links} />);
    const row = screen.getByRole('button', { name: /Height/ });
    expect(row).toHaveAttribute('title', 'Show this control');
    fireEvent.click(row);
    expect(onShowMe).toHaveBeenCalledWith('Height');
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('points a nested setting at the setting that holds it, then at its group', () => {
    const holder = linksTo(['Base']);
    const { unmount } = render(<AskAiSettingGroups groups={groups} links={holder.links} />);
    fireEvent.click(screen.getByRole('button', { name: /Magnets/ }));
    expect(holder.onShowMe).toHaveBeenCalledWith('Base');
    unmount();

    const group = linksTo(['Magnets']);
    render(<AskAiSettingChanges call={call()} previewing links={group.links} />);
    fireEvent.click(screen.getByRole('button', { name: /Magnet holes/ }));
    expect(group.onShowMe).toHaveBeenCalledWith('Magnets');
  });

  it('keeps a row plain when the tool on screen has none of its names, or without links', () => {
    const { links } = linksTo([]);
    const { unmount } = render(<AskAiSettingGroups groups={groups} links={links} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('Height')).toBeInTheDocument();
    unmount();
    render(<AskAiSettingGroups groups={groups} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
