// @vitest-environment jsdom
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LazyDrawerDialog } from './LazyDrawerDialog';

const pen = vi.hoisted(() => ({ fails: false, renders: 0 }));

vi.mock('../drawerDialogs', () => ({
  CornerCutsDialog: () => <p>corners</p>,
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
    // The open dialog is from the same file, so a mounted pen dialog renders before it.
    const dialogs = (penOpen: boolean) => (
      <>
        {dialog(penOpen)}
        <LazyDrawerDialog dialog="corners" open onClose={vi.fn()} />
      </>
    );
    const { rerender } = render(dialogs(false));
    await screen.findByText('corners');
    expect(pen.renders).toBe(0);

    rerender(dialogs(true));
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

  it('shows a message that closes when the dialog fails, and opens the dialog again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    pen.fails = true;
    function Panel() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>open</button>
          <LazyDrawerDialog dialog="pen" open={open} onClose={() => setOpen(false)} />
        </>
      );
    }
    render(<Panel />);
    fireEvent.click(screen.getByText('open'));
    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument();

    pen.fails = false;
    fireEvent.click(screen.getByText('open'));
    expect(await screen.findByText('points: 0')).toBeInTheDocument();
  });
});
