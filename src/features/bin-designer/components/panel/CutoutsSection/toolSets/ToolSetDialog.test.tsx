import { describe, expect, it, beforeEach, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import type { Cutout, ToolSetSpec } from '@/features/bin-designer/types';
import { ToolSetDialog } from './ToolSetDialog';

const SPEC: ToolSetSpec = {
  family: 'combinationWrench',
  units: 'metric',
  sizes: ['13'],
  style: 'flat',
  clearanceMm: 0.4,
  labelSizeMm: 5,
  fingerChannel: true,
};

const POCKET: Cutout = {
  id: 'p13',
  shape: 'rectangle',
  x: 5,
  y: 5,
  width: 20,
  depth: 20,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
};

describe('ToolSetDialog', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it('adds the picked sizes as a set and closes', () => {
    const onClose = vi.fn();
    render(<ToolSetDialog setId={null} onClose={onClose} />);
    expect(screen.getByTestId('tool-set-preview')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '8', pressed: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Add set' }));

    const sets = Object.values(useDesignerStore.getState().params.cutoutToolSets ?? {});
    expect(sets).toHaveLength(1);
    expect(sets[0]?.sizes).not.toContain('8');
    expect(onClose).toHaveBeenCalled();
  });

  it('offers each kind of tool but sockets', () => {
    render(<ToolSetDialog setId={null} onClose={vi.fn()} />);
    const kinds = within(screen.getByRole('radiogroup', { name: 'Tool' })).getAllByRole('radio');
    const names = ['Combination wrenches', 'Hex keys', 'Batteries', 'Drill bits'];
    expect(kinds.map((kind) => kind.textContent)).toEqual(names);
  });

  it('switches to the SAE table and its first preset', () => {
    render(<ToolSetDialog setId={null} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'SAE' }));
    expect(screen.getByRole('button', { name: '1/2', pressed: true })).toBeInTheDocument();
  });

  it('adds a hex key set from its own table, and says which keys it fits', () => {
    render(<ToolSetDialog setId={null} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Hex keys' }));
    expect(screen.getByRole('button', { name: '2.5', pressed: true })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '24' })).toBeNull();
    expect(screen.getByText(/standard short-arm keys/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add set' }));

    const [set] = Object.values(useDesignerStore.getState().params.cutoutToolSets ?? {});
    expect(set).toMatchObject({ family: 'hexKey', units: 'metric' });
    expect(set?.sizes).toContain('2.5');
    const names = useDesignerStore.getState().params.cutouts.map((c) => c.name);
    expect(names).toContain('2.5 mm hex key');
  });

  it('adds a battery set with the picked number of each size', () => {
    useDesignerStore.getState().setParams({ style: 'solid' });
    render(<ToolSetDialog setId={null} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Batteries' }));
    expect(screen.queryByRole('radio', { name: 'SAE' })).toBeNull();
    expect(screen.queryByText('Finger channel')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Increase C battery' }));
    const triple = screen.getByRole('spinbutton', { name: 'AAA battery' });
    fireEvent.change(triple, { target: { value: '0' } });
    fireEvent.blur(triple);
    expect(screen.getByText(/The bin grows to .* 5 units high/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add set' }));

    const { params } = useDesignerStore.getState();
    const [set] = Object.values(params.cutoutToolSets ?? {});
    expect(set).toMatchObject({ family: 'roundCell', fingerChannel: false });
    expect(set?.sizes).toEqual([...Array.from({ length: 8 }, () => 'AA'), 'C']);
    expect(params.height).toBe(5);
    expect(params.cutouts.map((c) => c.name)).toContain('AA battery');
  });

  it('says how the tools of each family sit in the bin', () => {
    render(<ToolSetDialog setId={null} onClose={vi.fn()} />);
    const shaped = /Each tool gets a pocket in its shape/;
    expect(screen.getByText(shaped)).toBeInTheDocument();
    for (const [family, depth] of [
      ['Batteries', 25],
      ['Drill bits', 20],
    ]) {
      fireEvent.click(screen.getByRole('radio', { name: String(family) }));
      expect(screen.queryByText(shaped)).toBeNull();
      expect(
        screen.getByText(`Each one stands upright in a round hole, ${depth} mm deep.`)
      ).toBeInTheDocument();
    }
  });

  it('cannot add a battery set with no batteries', () => {
    render(<ToolSetDialog setId={null} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Batteries' }));
    for (const field of screen.getAllByRole('spinbutton', { name: /battery/ })) {
      fireEvent.change(field, { target: { value: '0' } });
      fireEvent.blur(field);
    }
    expect(screen.getByRole('button', { name: 'Add set' })).toBeDisabled();
    expect(screen.getByText('Pick at least one size.')).toBeInTheDocument();
  });

  it('adds inch drill bits, and gives the channel back to wrenches', () => {
    render(<ToolSetDialog setId={null} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Drill bits' }));
    fireEvent.click(screen.getByRole('radio', { name: 'SAE' }));
    expect(screen.getByRole('button', { name: '13/64', pressed: true })).toBeInTheDocument();
    expect(screen.queryByText('Finger channel')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add set' }));
    const names = useDesignerStore.getState().params.cutouts.map((c) => c.name);
    expect(names).toContain('13/64 in drill bit');

    fireEvent.click(screen.getByRole('radio', { name: 'Combination wrenches' }));
    expect(screen.getByRole('switch', { name: 'Finger channel' })).toBeChecked();
  });

  it('keeps the finger channel off from wrenches to hex keys', () => {
    render(<ToolSetDialog setId={null} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Finger channel' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Hex keys' }));
    expect(screen.getByRole('switch', { name: 'Finger channel' })).not.toBeChecked();
  });

  it('says nothing about growth when the open bin holds the set', () => {
    useDesignerStore.getState().setParams({ style: 'solid', width: 6, depth: 6, height: 8 });
    render(<ToolSetDialog setId={null} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Batteries' }));
    expect(screen.queryByText(/The bin grows/)).toBeNull();
  });

  it('names the size that the bin then has, beside a pocket too', () => {
    const own = { ...POCKET, x: 7, y: 32 };
    useDesignerStore.getState().setParams({ style: 'solid', width: 4, depth: 4, cutouts: [own] });
    render(<ToolSetDialog setId={null} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Batteries' }));
    expect(screen.getByText(/The bin grows to 4 × 4 units, 5 units high/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add set' }));
    const { params } = useDesignerStore.getState();
    expect(params).toMatchObject({ width: 4, depth: 4, height: 5 });
  });

  it('cannot add a set with no sizes', () => {
    render(<ToolSetDialog setId={null} onClose={vi.fn()} />);
    for (const on of screen.getAllByRole('button', { pressed: true })) fireEvent.click(on);
    expect(screen.getByRole('button', { name: 'Add set' })).toBeDisabled();
    expect(screen.getByText('Pick at least one size.')).toBeInTheDocument();
  });

  it('edits an existing set with a warning that its pockets are rebuilt', () => {
    useDesignerStore.getState().setParams({ cutoutToolSets: { g1: SPEC } });
    render(<ToolSetDialog setId="g1" onClose={vi.fn()} />);
    expect(screen.getByRole('button', { name: '13', pressed: true })).toBeInTheDocument();
    expect(screen.getByText(/rebuilds the set/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Update set' })).toBeEnabled();
  });

  it('says before Add when the set does not fit, and cannot add it', () => {
    useDesignerStore.getState().setParams({
      width: 2,
      depth: 2,
      cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] },
    });
    render(<ToolSetDialog setId={null} onClose={vi.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent(/does not fit this bin/);
    expect(screen.getByRole('button', { name: 'Add set' })).toBeDisabled();
  });

  it('cannot update a set with a locked pocket, and says why', () => {
    useDesignerStore.getState().setParams({
      cutoutToolSets: { g1: SPEC },
      cutouts: [{ ...POCKET, parentGroups: ['g1'], toolSetPart: 'pocket:13', locked: true }],
    });
    render(<ToolSetDialog setId="g1" onClose={vi.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent(/Unlock the pockets/);
    expect(screen.getByRole('button', { name: 'Update set' })).toBeDisabled();
  });

  it('stays an edit when the set recipe goes away while it is open', () => {
    useDesignerStore.getState().setParams({
      cutoutToolSets: { g1: SPEC },
      cutouts: [{ ...POCKET, parentGroups: ['g1'], toolSetPart: 'pocket:13' }],
    });
    render(<ToolSetDialog setId="g1" onClose={vi.fn()} />);
    act(() => useDesignerStore.getState().setParams({ cutoutToolSets: undefined }));
    fireEvent.click(screen.getByRole('button', { name: 'Update set' }));
    const { params } = useDesignerStore.getState();
    expect(Object.keys(params.cutoutToolSets ?? {})).toEqual(['g1']);
    expect(params.cutouts.some((c) => c.id === 'p13' && c.width === 20)).toBe(false);
  });

  it('says the bin prints in pieces when the planned bin is larger than the bed', () => {
    render(<ToolSetDialog setId={null} onClose={vi.fn()} />);
    expect(screen.getByText(/so it prints in pieces/)).toBeInTheDocument();
  });

  it('only says the bin is larger when splitting is off', () => {
    useDesignerStore.getState().setParams({ splitToFitBed: false });
    render(<ToolSetDialog setId={null} onClose={vi.fn()} />);
    expect(
      screen.getByText('With this set, the bin is larger than your print bed.')
    ).toBeInTheDocument();
  });

  it('has no bed note for a set whose bin fits the bed', () => {
    render(<ToolSetDialog setId={null} onClose={vi.fn()} />);
    for (const on of screen.getAllByRole('button', { pressed: true })) fireEvent.click(on);
    fireEvent.click(screen.getByRole('button', { name: '10', pressed: false }));
    expect(screen.queryByText(/larger than your print bed/)).not.toBeInTheDocument();
  });
});
