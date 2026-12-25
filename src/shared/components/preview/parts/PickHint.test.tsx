import { createRef } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { PickHintHandle } from './PickHint';
import { PickHint } from './PickHint';

const TEXT = "Parts of a slanted bin can't be selected.";
const handle = createRef<PickHintHandle>();
const onOpen = vi.fn();
const show = (list = true) =>
  render(
    <div data-testid="view">
      <PickHint
        handle={handle}
        text={TEXT}
        {...(list ? { list: { label: 'Bin features', onOpen } } : {})}
      />
    </div>
  );
const at = (x: number, y: number): void => act(() => handle.current?.show(x, y));
const hint = () => screen.queryByText(TEXT);

it('comes with a click, over the spot, and is read out', () => {
  show();
  expect(hint()).toBeNull();
  const view = screen.getByTestId('view');
  view.getBoundingClientRect = () => new DOMRect(300, 40, 1000, 700);
  at(800, 440);
  expect(hint()).toBeVisible();
  expect(screen.getByRole('status')).toHaveTextContent(TEXT);
  const card = hint()?.parentElement;
  expect(card).toHaveStyle({ transform: 'translate(500px, 388px)' });
  at(600, 240);
  expect(card).toHaveStyle({ transform: 'translate(300px, 188px)' });
});

it('goes with the next press, turn of the wheel or key anywhere', () => {
  show();
  for (const next of [
    () => fireEvent.pointerDown(document.body),
    () => fireEvent.wheel(document.body),
    () => fireEvent.wheel(screen.getByRole('button')),
    () => fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true }),
    () => fireEvent.keyDown(screen.getByRole('button'), { key: 'Escape' }),
  ]) {
    at(100, 100);
    expect(hint()).toBeVisible();
    next();
    expect(hint()).toBeNull();
  }
});

it('stays while someone goes to its button, which opens the list and closes it', () => {
  show();
  at(100, 100);
  const button = screen.getByRole('button', { name: 'Bin features' });
  fireEvent.keyDown(document.body, { key: 'Tab' });
  fireEvent.pointerDown(button);
  fireEvent.keyDown(button, { key: 'Enter' });
  expect(hint()).toBeVisible();
  fireEvent.click(button);
  expect(onOpen).toHaveBeenCalledOnce();
  expect(hint()).toBeNull();
});

it('has no button where the page has no list', () => {
  show(false);
  at(100, 100);
  expect(hint()).toBeVisible();
  expect(screen.queryByRole('button')).toBeNull();
});
