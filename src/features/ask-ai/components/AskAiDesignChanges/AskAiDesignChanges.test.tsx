import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { PreparedCall } from '@/agent/client/session';
import { registerChangeOwner, registerDesignOnScreen } from '../../adapter';
import type { ChangeBuild } from '../../adapter';
import type { DesignCallData, DesignPlan } from '../../utils/designCalls';
import { AskAiDesignChanges } from './AskAiDesignChanges';

const owner = {
  build: null as ChangeBuild | null,
  error: null as string | null,
  openId: 'd1' as string | null,
  listeners: new Set<() => void>(),
  set(build: ChangeBuild | null, error: string | null = null) {
    this.build = build;
    this.error = error;
    for (const listener of this.listeners) listener();
  },
};
registerChangeOwner('design', {
  subscribe: (listener) => {
    owner.listeners.add(listener);
    return () => owner.listeners.delete(listener);
  },
  build: () => owner.build,
  buildError: () => owner.error,
  canUndo: () => false,
  undo: () => true,
});
registerDesignOnScreen({
  subscribe: (listener) => {
    owner.listeners.add(listener);
    return () => owner.listeners.delete(listener);
  },
  shows: (design) => design.designId === owner.openId,
  inSession: () => false,
});

const PLAN: DesignPlan = { resize: 2, locked: 1, unlink: 0, variantBins: 3, collab: false };

const call = (data: Partial<DesignCallData> = {}, unavailable = false): PreparedCall => ({
  id: 'd',
  kind: 'change',
  title: 'Make it taller',
  preview: null,
  data: {
    tool: 'design',
    input: {},
    target: 'open',
    designId: 'd1',
    name: null,
    changes: [
      { path: 'height', from: 3, to: 6 },
      { path: 'label.enabled', from: false, to: true },
    ],
    plan: PLAN,
    ...data,
  } satisfies DesignCallData,
  unavailable,
});

beforeEach(() => owner.set(null));

describe('AskAiDesignChanges', () => {
  it('lists the moved settings under the designer page that holds them', () => {
    render(<AskAiDesignChanges call={call()} previewing={false} />);
    expect(screen.getByText('Shape')).toBeInTheDocument();
    expect(screen.getByText('Height')).toBeInTheDocument();
    expect(screen.getByText('Interior')).toBeInTheDocument();
    expect(screen.getByText('Label tabs')).toBeInTheDocument();
  });

  it('says what the placed bins that link to the design do, and leaves out the empty rows', () => {
    render(<AskAiDesignChanges call={call()} previewing={false} />);
    expect(screen.getByText('Resize to match: 2')).toBeInTheDocument();
    expect(screen.getByText('Keep their size (size-locked): 1')).toBeInTheDocument();
    expect(screen.getByText(/update when the layout opens: 3/)).toBeInTheDocument();
    expect(screen.queryByText(/Unlink/)).not.toBeInTheDocument();
    expect(screen.queryByText(/shared live/)).not.toBeInTheDocument();
  });

  it('says that a live shared layout updates its bins when it opens', () => {
    render(
      <AskAiDesignChanges call={call({ plan: { ...PLAN, collab: true } })} previewing={false} />
    );
    expect(screen.getByText(/shared live/)).toBeInTheDocument();
  });

  it('names a new design', () => {
    render(
      <AskAiDesignChanges
        call={call({ target: 'new', name: 'Spice tray', designId: null, plan: null })}
        previewing={false}
      />
    );
    expect(screen.getByText('New design: “Spice tray”')).toBeInTheDocument();
  });

  it('names a copy and the design that it copies', () => {
    render(
      <AskAiDesignChanges
        call={call({ target: 'copy', name: 'Vice Grips 6', source: 'Vice Grips', plan: null })}
        previewing={false}
      />
    );
    expect(screen.getByText('Copy “Vice Grips 6” of “Vice Grips”')).toBeInTheDocument();
  });

  it('lists each design of a card with more designs, with its name and its settings', () => {
    render(
      <AskAiDesignChanges
        call={call({
          target: 'new',
          name: 'Tray 1x1',
          designId: null,
          plan: null,
          changes: [{ path: 'height', from: 3, to: 6 }],
          more: [
            { name: 'Tray 2x1', changes: [{ path: 'width', from: 2, to: 1 }] },
            { name: 'Tray 3x2', changes: [{ path: 'label.enabled', from: false, to: true }] },
          ],
        })}
        previewing={false}
      />
    );
    const designs = screen.getAllByRole('listitem').filter((item) => item.dataset.design);
    expect(designs.map((item) => item.dataset.design)).toEqual([
      'Tray 1x1',
      'Tray 2x1',
      'Tray 3x2',
    ]);
    expect(within(designs[0]).getByText('New design: “Tray 1x1”')).toBeInTheDocument();
    expect(within(designs[0]).getByText('Height')).toBeInTheDocument();
    expect(within(designs[1]).getByText('New design: “Tray 2x1”')).toBeInTheDocument();
    expect(within(designs[1]).getByText('Width')).toBeInTheDocument();
    expect(within(designs[2]).getByText('Label tabs')).toBeInTheDocument();
    expect(within(designs[2]).queryByText('Height')).not.toBeInTheDocument();
  });

  it('follows the build of the preview while the card waits in the designer', () => {
    owner.set('building');
    render(<AskAiDesignChanges call={call()} previewing />);
    expect(screen.getByRole('status')).toHaveTextContent('The bin designer builds the preview.');
    act(() => owner.set('built'));
    expect(screen.getByRole('status')).toHaveTextContent('shows these changes until you choose');
    act(() => owner.set('failed', 'The wall is too thin.'));
    expect(screen.getByRole('status')).toHaveTextContent(
      'The preview did not build: The wall is too thin.'
    );
  });

  it('shows no build while the card waits in another tool', () => {
    owner.set('building');
    render(<AskAiDesignChanges call={call()} previewing={false} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('asks to open the design in Bins when the designer could not prepare it', () => {
    render(
      <AskAiDesignChanges call={call({ changes: [], plan: null }, true)} previewing={false} />
    );
    expect(screen.getByText('Open the design in Bins, then ask again.')).toBeInTheDocument();
    expect(screen.queryByText(/could not prepare/)).toBeNull();
  });

  it('says that the app could not prepare the change when Bins was on screen', () => {
    render(
      <AskAiDesignChanges
        call={call({ changes: [], plan: null, prepareFailed: true }, true)}
        previewing={false}
      />
    );
    expect(
      screen.getByText('The app could not prepare this change. Try again.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/Open the design/)).toBeNull();
  });

  it('lists pocket changes line by line, and says that the board shows them as ghosts', () => {
    owner.set('built');
    const rect = {
      shape: 'rectangle',
      x: 2,
      y: 2,
      width: 20,
      depth: 10,
      rotation: 0,
      cutDepth: 5,
      label: '',
    };
    render(
      <AskAiDesignChanges
        call={call({
          pockets: true,
          plan: null,
          changes: [
            { path: 'cutouts.n1', from: null, to: rect },
            { path: 'cutouts.p1', from: rect, to: { ...rect, x: 4 } },
          ],
        })}
        previewing
      />
    );
    expect(screen.getByText('Add a Rectangle, 20 × 10 mm at x 2, y 2')).toBeInTheDocument();
    expect(screen.getByText('Change the Rectangle, 20 × 10 mm at x 2, y 2')).toBeInTheDocument();
    expect(screen.getByText('X position: 2 mm → 4 mm')).toBeInTheDocument();
    expect(screen.queryByText('Shape')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('marks the pockets as ghosts');
  });

  it('lists the raised shapes of a design change, and names them as the ghosts', () => {
    owner.set('built');
    const peg = { shape: 'circle', x: 5, y: 5, width: 8, depth: 8, rotation: 0, cutDepth: 50 };
    const changes = [{ path: 'raisedShapes.n1', from: null, to: peg }];
    render(<AskAiDesignChanges call={call({ plan: null, pocketChanges: changes })} previewing />);
    expect(
      screen.getByText('Add a raised shape: Circle, 8 × 8 mm at x 5, y 5')
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('marks the raised shapes as ghosts');
  });

  it('lists the findings of the proposed design, problems first, and marks the added ones', () => {
    render(
      <AskAiDesignChanges
        call={call({
          pockets: true,
          plan: null,
          changes: [],
          findings: [
            { code: 'pocketUnderLip', severity: 'warning', count: 1, mm: 2, added: false },
            { code: 'pocketThinWall', severity: 'problem', count: 2, mm: 0.8, added: true },
            { code: 'pocketThinFloor', severity: 'problem', count: 1, mm: 0.6, added: false },
          ],
        })}
        previewing={false}
      />
    );
    const rows = within(screen.getByRole('list', { name: 'Checks of the changed design' }))
      .getAllByRole('listitem')
      .map((row) => row.textContent);
    expect(rows).toEqual([
      'Problem: Thin wall · Added by this change',
      'Problem: Thin floor',
      'Warning: Pocket under the lip',
    ]);
  });

  it('names an old size and its nearest step', () => {
    const size = { code: 'sizeOutOfRange', severity: 'problem', added: false } as const;
    render(
      <AskAiDesignChanges
        call={call({
          findings: [
            { ...size, key: 'width', value: 6.6, nearestStep: 6.5 },
            { ...size, key: 'wallThickness' },
          ],
        })}
        previewing={false}
      />
    );
    const list = screen.getByRole('list', { name: 'Checks of the changed design' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      'Problem: Width is 6.6. The nearest step is 6.5.',
      'Problem: Setting out of range',
    ]);
  });

  it('says that the checks did not run when they failed, over any list', () => {
    render(
      <AskAiDesignChanges
        call={call({
          checksFailed: true,
          findings: [{ code: 'binTooTall', severity: 'problem', added: true }],
        })}
        previewing={false}
      />
    );
    expect(
      screen.getByText(
        'The checks did not run on the changed design, so its problems are not known.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/Taller than the drawer/)).not.toBeInTheDocument();
  });

  it('says that the checks found nothing on an empty list, and nothing without checks', () => {
    const { rerender } = render(
      <AskAiDesignChanges call={call({ findings: [] })} previewing={false} />
    );
    expect(screen.getByText('The checks found nothing on the changed design.')).toBeInTheDocument();
    rerender(<AskAiDesignChanges call={call()} previewing={false} />);
    expect(screen.queryByText(/The checks/)).not.toBeInTheDocument();
  });

  it('lists the settings and the pockets of one design change on one card', () => {
    owner.set('built');
    const tape = { shape: 'circle', x: 10, y: 10, width: 66, depth: 66, rotation: 0, label: '' };
    render(
      <AskAiDesignChanges
        call={call({
          plan: null,
          changes: [{ path: 'height', from: 3, to: 6 }],
          pocketChanges: [{ path: 'cutouts.n1', from: null, to: tape }],
        })}
        previewing
      />
    );
    expect(screen.getByText('Height')).toBeInTheDocument();
    expect(screen.getByText(/^Add a Circle, 66 × 66 mm/)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('marks the pockets as ghosts');
  });
});

describe('AskAiDesignChanges with links', () => {
  const onShowMe = vi.fn();
  const links = {
    showMe: { showMe: (label: string) => label === 'Height', title: 'Show this control' },
    onShowMe,
  };
  const height = (): HTMLElement | null => screen.queryByRole('button', { name: /Height/ });

  it('links a setting only while the designer shows the design of the change', () => {
    owner.openId = 'd1';
    render(<AskAiDesignChanges call={call()} previewing links={links} />);
    fireEvent.click(screen.getByRole('button', { name: /Height/ }));
    expect(onShowMe).toHaveBeenCalledWith('Height');
    act(() => {
      owner.openId = 'd2';
      owner.set(null);
    });
    expect(height()).not.toBeInTheDocument();
    expect(screen.getByText('Height')).toBeInTheDocument();
  });

  it('keeps the settings of a new design plain', () => {
    owner.openId = 'd1';
    render(
      <AskAiDesignChanges call={call({ target: 'new', name: 'Spare' })} previewing links={links} />
    );
    expect(height()).not.toBeInTheDocument();
  });
});
