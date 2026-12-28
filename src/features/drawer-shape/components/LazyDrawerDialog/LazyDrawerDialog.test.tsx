// @vitest-environment jsdom
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LazyDrawerDialog } from './LazyDrawerDialog';

const pen = vi.hoisted(() => ({ fails: false, renders: 0 }));

vi.mock('../drawerDialogs', () => ({
  CornerCutsDialog: () => null,
  ShapeEditorDialog: () => null,
  PenShapeDialog: ({ open }: { open: boolean }) => {
    const [points, setPoints] = useState(0);
    pen.renders++;
    if (pen.fails) throw new Error('no pen editor');
    return open ? <button onClick={() => setPoints(points + 1)}>points: {points}</button> : null;
  },
}));

const dialog = (open: boolean) => <LazyDrawerDialog dialog="pen" open={open} onClose={vi.fn()} />;

describe('LazyDrawerDialog', () => {
  beforeEach(() => {
    pen.fails = false;
    pen.renders = 0;
  });

  it('mounts the dialog on its first open', async () => {
    const { rerender } = render(dialog(false));
    await import('../drawerDialogs');
    expect(pen.renders).toBe(0);

    rerender(dialog(true));
    expect(await screen.findByText('points: 0')).toBeInTheDocument();
  });

  it('keeps the state of the dialog between opens', async () => {
    const { rerender } = render(dialog(true));
    fireEvent.click(await screen.findByText('points: 0'));
    rerender(dialog(false));
    expect(screen.queryByRole('button')).not.toBeInTheDocument();

    rerender(dialog(true));
    expect(screen.getByText('points: 1')).toBeInTheDocument();
  });

  it('keeps the rest of the panel when the dialog fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    pen.fails = true;
    render(
      <>
        <p>panel</p>
        {dialog(true)}
      </>
    );
    await vi.waitFor(() => expect(pen.renders).toBeGreaterThan(0));
    expect(screen.getByText('panel')).toBeInTheDocument();
  });
});
