import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useLabsStore } from '@/core/store/labs';
import { usePointedSettings } from './usePointedSettings';

const onPoint = vi.fn();

function Panel() {
  return (
    <div data-help-target="outside">
      <div data-testid="panel" {...usePointedSettings(onPoint)}>
        <section data-help-target="walls">
          <span>Thickness</span>
          <div data-help-target="walls-left">
            <b>Left</b>
          </div>
        </section>
        <p>Nothing</p>
      </div>
    </div>
  );
}
const over = (text: string, pointerType = 'mouse'): void =>
  void fireEvent.pointerOver(screen.getByText(text), { pointerType });
const rest = (): void => act(() => void vi.advanceTimersByTime(200));

beforeEach(() => {
  vi.useFakeTimers();
  onPoint.mockClear();
  useLabsStore.getState().enableFeature('model_editing');
});
afterEach(() => vi.useRealTimers());

it('names the control under the mouse and the sections round it, up to the panel', () => {
  render(<Panel />);
  over('Left');
  expect(onPoint).not.toHaveBeenCalled();
  rest();
  expect(onPoint.mock.calls).toEqual([[['walls-left', 'walls']]]);
  over('Thickness');
  rest();
  expect(onPoint).toHaveBeenLastCalledWith(['walls']);
  over('Nothing');
  rest();
  expect(onPoint).toHaveBeenLastCalledWith([]);
});

it('says nothing of what the mouse only crosses, and says so at once when it leaves', () => {
  render(<Panel />);
  over('Left');
  over('Nothing');
  rest();
  expect(onPoint).not.toHaveBeenCalled();
  over('Left');
  rest();
  fireEvent.pointerLeave(screen.getByTestId('panel'));
  expect(onPoint).toHaveBeenLastCalledWith([]);
});

it('takes no notice of a finger', () => {
  render(<Panel />);
  over('Left', 'touch');
  rest();
  expect(onPoint).not.toHaveBeenCalled();
});

it('lets go as the panel goes', () => {
  const { unmount } = render(<Panel />);
  over('Left');
  rest();
  unmount();
  expect(onPoint).toHaveBeenLastCalledWith([]);
});

it('lets go as the feature goes off, also of what the mouse has only begun to rest on', () => {
  render(<Panel />);
  const setOn = (on: boolean): void =>
    act(() => {
      const { enableFeature, disableFeature } = useLabsStore.getState();
      (on ? enableFeature : disableFeature)('model_editing');
    });
  over('Left');
  rest();
  setOn(false);
  expect(onPoint).toHaveBeenLastCalledWith([]);
  setOn(true);
  over('Left');
  setOn(false);
  onPoint.mockClear();
  rest();
  expect(onPoint).not.toHaveBeenCalled();
});

it('lets go at once from an empty spot too, however it ends', () => {
  const { unmount } = render(<Panel />);
  const restThenMoveOff = (): void => {
    over('Left');
    rest();
    over('Nothing');
    expect(onPoint).toHaveBeenLastCalledWith(['walls-left', 'walls']);
  };
  restThenMoveOff();
  fireEvent.pointerLeave(screen.getByTestId('panel'));
  expect(onPoint).toHaveBeenLastCalledWith([]);
  restThenMoveOff();
  unmount();
  expect(onPoint).toHaveBeenLastCalledWith([]);
});
