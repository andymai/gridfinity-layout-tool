import { beforeEach, describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import type { PreparedCall } from '@/agent/client/session';
import { registerChangeOwner } from '../../adapter';
import type { ChangeBuild } from '../../adapter';
import type { DesignCallData, DesignPlan } from '../../utils/designCalls';
import { AskAiDesignChanges } from './AskAiDesignChanges';

const owner = {
  build: null as ChangeBuild | null,
  error: null as string | null,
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
  undo: () => undefined,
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

  it('flags the thin plastic that a small arrange gap leaves, and only then', () => {
    const { rerender } = render(
      <AskAiDesignChanges
        call={call({ pockets: true, plan: null, changes: [], thinMm: 0.8 })}
        previewing={false}
      />
    );
    expect(
      screen.getByText(
        'The gap leaves only 0.8 mm of plastic at its thinnest. 1.2 mm or more prints well.'
      )
    ).toBeInTheDocument();
    rerender(
      <AskAiDesignChanges
        call={call({ pockets: true, plan: null, changes: [] })}
        previewing={false}
      />
    );
    expect(screen.queryByText(/at its thinnest/)).not.toBeInTheDocument();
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
